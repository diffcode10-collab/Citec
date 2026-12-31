import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import '../modelos.dart';

/// No hay señal o el servidor no responde: se reintenta después.
class SinConexion implements Exception {
  const SinConexion();
}

/// La sesión venció o fue cerrada: hay que volver a ingresar.
class SesionVencida implements Exception {
  const SesionVencida();
}

/// El servidor respondió con un error que se le muestra a la persona.
class ErrorApi implements Exception {
  const ErrorApi(this.mensaje, this.estado);

  final String mensaje;
  final int estado;

  @override
  String toString() => mensaje;
}

/// Dónde se guardan los tokens de la sesión (almacenamiento cifrado en la app).
abstract interface class Credenciales {
  Future<String?> leer(String clave);
  Future<void> guardar(String clave, String valor);
  Future<void> borrarTodo();
}

class CredencialesEnMemoria implements Credenciales {
  final _valores = <String, String>{};

  @override
  Future<String?> leer(String clave) async => _valores[clave];

  @override
  Future<void> guardar(String clave, String valor) async => _valores[clave] = valor;

  @override
  Future<void> borrarTodo() async => _valores.clear();
}

typedef _Archivo = ({Map<String, String> campos, List<int> bytes});

/// Datos de la persona que inició sesión.
class UsuarioCampo {
  const UsuarioCampo({required this.nombre, required this.debeCambiarClave});

  final String nombre;
  final bool debeCambiarClave;
}

/// Cliente de las rutas `/api/campo` del servidor.
///
/// El token de acceso dura 15 minutos: ante un 401 se renueva con el de refresco (30 días) y se
/// repite la petición. El de refresco no cambia al renovar, así que perder una respuesta por falta
/// de señal no cierra la sesión.
class ApiCampo {
  ApiCampo({required this.base, required this.credenciales, http.Client? cliente})
      : _http = cliente ?? http.Client();

  /// Raíz de la API, por ejemplo `https://ejemplo.pe/api`.
  final String base;
  final Credenciales credenciales;
  final http.Client _http;

  static const _acceso = 'acceso';
  static const _refresco = 'refresco';
  static const _espera = Duration(seconds: 25);
  static const _esperaFoto = Duration(seconds: 90);

  Future<bool> haySesion() async => (await credenciales.leer(_refresco)) != null;

  Future<UsuarioCampo> ingresar(String usuario, String clave) async {
    final r = await _enviar('POST', '/campo/login', cuerpo: {'usuario': usuario, 'clave': clave});
    final j = _cuerpo(r);
    await credenciales.guardar(_acceso, j['accessToken'] as String);
    await credenciales.guardar(_refresco, j['refreshToken'] as String);
    return _usuario(j['usuario'] as Map<String, dynamic>);
  }

  Future<void> cambiarClave(String actual, String nueva) async {
    final refresco = await credenciales.leer(_refresco);
    _cuerpo(await _conSesion('POST', '/campo/cambiar-clave', cuerpo: {
      'claveActual': actual,
      'claveNueva': nueva,
      'refreshToken': ?refresco,
    }));
  }

  /// Cierra la sesión en el servidor (si hay señal) y borra los tokens del teléfono.
  Future<void> salir() async {
    final refresco = await credenciales.leer(_refresco);
    if (refresco != null) {
      try {
        await _enviar('POST', '/campo/salir', cuerpo: {'refreshToken': refresco});
      } on SinConexion {
        // Sin señal: la sesión del servidor vence sola.
      }
    }
    await credenciales.borrarTodo();
  }

  Future<Descarga> servicios() async =>
      Descarga.deJson(_cuerpo(await _conSesion('GET', '/campo/servicios')));

  /// Días que la persona ya trabajó, del más reciente al más antiguo.
  Future<PaginaHistorial> historial({String q = '', int pagina = 1}) async {
    final consulta = Uri(queryParameters: {if (q.isNotEmpty) 'q': q, 'pagina': '$pagina'}).query;
    return PaginaHistorial.deJson(_cuerpo(await _conSesion('GET', '/campo/historial?$consulta')));
  }

  Future<DiaServicio> delHistorial(int diaId) async =>
      DiaServicio(_cuerpo(await _conSesion('GET', '/campo/historial/$diaId')));

  Future<List<ResultadoOperacion>> enviarOperaciones(List<Operacion> operaciones) async {
    final j = _cuerpo(await _conSesion('POST', '/campo/operaciones', cuerpo: {
      'operaciones': [for (final o in operaciones) o.aEnvio()],
    }));
    return [
      for (final r in j['resultados'] as List)
        ResultadoOperacion.deJson(r as Map<String, dynamic>),
    ];
  }

  /// Sube una foto con sus datos. Lanza [FileSystemException] si el archivo ya no está.
  Future<ResultadoOperacion> subirFoto(FotoLocal foto) async {
    final archivo = (campos: foto.aEnvio(), bytes: await File(foto.ruta).readAsBytes());
    return ResultadoOperacion.deJson(
      _cuerpo(await _conSesion('POST', '/campo/fotos', archivo: archivo)),
    );
  }

  /// Una foto del informe que ya está en el servidor (propia o de un compañero).
  Future<Uint8List> traerFoto(int adjuntoId) async {
    final r = await _conSesion('GET', '/campo/fotos/$adjuntoId');
    if (r.statusCode >= 200 && r.statusCode < 300) return r.bodyBytes;
    _cuerpo(r);
    throw ErrorApi('No se pudo abrir la foto.', r.statusCode);
  }

  Future<http.Response> _conSesion(
    String metodo,
    String ruta, {
    Object? cuerpo,
    _Archivo? archivo,
  }) async {
    var token = await credenciales.leer(_acceso);
    if (token != null) {
      final r = await _enviar(metodo, ruta, cuerpo: cuerpo, archivo: archivo, token: token);
      if (r.statusCode != 401) return r;
    }
    token = await _renovar();
    final r = await _enviar(metodo, ruta, cuerpo: cuerpo, archivo: archivo, token: token);
    if (r.statusCode == 401) throw const SesionVencida();
    return r;
  }

  Future<String> _renovar() async {
    final refresco = await credenciales.leer(_refresco);
    if (refresco == null) throw const SesionVencida();
    final r = await _enviar('POST', '/campo/renovar', cuerpo: {'refreshToken': refresco});
    if (r.statusCode == 401) {
      await credenciales.borrarTodo();
      throw const SesionVencida();
    }
    final token = _cuerpo(r)['accessToken'] as String;
    await credenciales.guardar(_acceso, token);
    return token;
  }

  Future<http.Response> _enviar(
    String metodo,
    String ruta, {
    Object? cuerpo,
    _Archivo? archivo,
    String? token,
  }) async {
    final url = Uri.parse('$base$ruta');
    final http.BaseRequest peticion;
    if (archivo != null) {
      peticion = http.MultipartRequest(metodo, url)
        ..fields.addAll(archivo.campos)
        // El servidor comprueba que extensión, tipo y contenido coincidan: hay que declarar el JPG.
        ..files.add(http.MultipartFile.fromBytes(
          'archivo',
          archivo.bytes,
          filename: 'foto.jpg',
          contentType: MediaType('image', 'jpeg'),
        ));
    } else {
      final simple = http.Request(metodo, url);
      if (cuerpo != null) {
        simple.headers['content-type'] = 'application/json';
        simple.body = jsonEncode(cuerpo);
      }
      peticion = simple;
    }
    peticion.headers['accept'] = 'application/json';
    if (token != null) peticion.headers['authorization'] = 'Bearer $token';
    // Una foto con poca señal tarda más que un registro de texto.
    final espera = archivo == null ? _espera : _esperaFoto;
    try {
      final respuesta = await _http.send(peticion).timeout(espera);
      final completa = await http.Response.fromStream(respuesta).timeout(espera);
      // 502–504: el servidor está caído o reiniciando; para la app es lo mismo que no tener señal.
      if (completa.statusCode >= 502 && completa.statusCode <= 504) throw const SinConexion();
      return completa;
    } on SocketException {
      throw const SinConexion();
    } on TimeoutException {
      throw const SinConexion();
    } on http.ClientException {
      throw const SinConexion();
    } on HandshakeException {
      throw const SinConexion();
    }
  }

  /// Devuelve el JSON de una respuesta correcta o lanza [ErrorApi] con el mensaje del servidor.
  Map<String, dynamic> _cuerpo(http.Response r) {
    Map<String, dynamic> json = const {};
    if (r.body.isNotEmpty) {
      try {
        final leido = jsonDecode(utf8.decode(r.bodyBytes));
        if (leido is Map<String, dynamic>) json = leido;
      } on FormatException {
        // Respuesta que no es JSON (por ejemplo, una página de error del proxy).
      }
    }
    if (r.statusCode >= 200 && r.statusCode < 300) return json;
    final mensaje = json['message'];
    throw ErrorApi(
      mensaje is String ? mensaje : 'El servidor respondió con un error (${r.statusCode}).',
      r.statusCode,
    );
  }

  UsuarioCampo _usuario(Map<String, dynamic> j) => UsuarioCampo(
        nombre: j['nombre'] as String,
        debeCambiarClave: j['debeCambiarClave'] == true,
      );
}
