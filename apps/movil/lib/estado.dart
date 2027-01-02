import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'datos/almacen.dart';
import 'datos/api.dart';
import 'datos/copias_fotos.dart';
import 'logica/avisos.dart';
import 'logica/proyeccion.dart';
import 'logica/sincronizador.dart';
import 'modelos.dart';

/// En qué pantalla debe estar la app.
enum Fase { cargando, sinSesion, cambiarClave, lista }

/// Posición del teléfono al registrar una acción (si se pudo obtener).
typedef Posicion = ({double latitud, double longitud, double? precision});

/// Estado de la app: la sesión, los días del técnico (con lo pendiente ya aplicado encima) y la
/// sincronización. Las pantallas solo leen de aquí y llaman a sus acciones.
class EstadoApp extends ChangeNotifier {
  EstadoApp({
    required this.almacen,
    required this.api,
    this.copias,
    Future<Posicion?> Function()? ubicar,
    DateTime Function()? ahora,
  })  : _ubicar = ubicar ?? (() async => null),
        _ahora = ahora ?? DateTime.now,
        _sincronizador =
            Sincronizador(almacen: almacen, api: api, copias: copias, ahora: ahora);

  final Almacen almacen;
  final ApiCampo api;
  final CopiasDeFotos? copias;
  final Future<Posicion?> Function() _ubicar;
  final DateTime Function() _ahora;
  final Sincronizador _sincronizador;
  static const _uuid = Uuid();

  Fase fase = Fase.cargando;
  String persona = '';
  List<DiaServicio> dias = const [];
  List<Operacion> operaciones = const [];
  List<FotoLocal> fotos = const [];
  List<String> conceptosGasto = const [];
  List<AvisoCampo> avisos = const [];

  /// Apariencia elegida en Ajustes: `AUTO` (la del teléfono), `CLARO` u `OSCURO`.
  String apariencia = 'AUTO';

  /// Notificaciones del teléfono, según Ajustes.
  bool notificarCambios = true;
  bool notificarManana = true;
  DateTime? sincronizadoEn;
  bool sincronizando = false;

  /// El último intento no llegó al servidor.
  bool sinConexion = false;

  bool _otraVez = false;

  /// Fecha de hoy según el teléfono (`AAAA-MM-DD`), para agrupar la agenda.
  String get hoy {
    final a = _ahora();
    String dos(int n) => n.toString().padLeft(2, '0');
    return '${a.year}-${dos(a.month)}-${dos(a.day)}';
  }

  Agenda get agenda => armarAgenda(dias, hoy);

  /// Registros y fotos que aún no llegan al servidor.
  int get porEnviar =>
      operaciones.where((o) => o.pendiente).length + fotos.where((f) => f.pendiente).length;
  List<Operacion> get rechazadas => operaciones.where((o) => o.rechazada).toList();

  /// Registros y fotos que el servidor rechazó y la persona aún no revisa.
  int get sinAceptar => rechazadas.length + fotos.where((f) => f.rechazada).length;

  /// Hay algo guardado en el teléfono (por enviar o rechazado sin revisar).
  int get avisosSinLeer => avisos.where((a) => !a.leido).length;

  /// Hay un informe enviado y la cuadrilla espera el OK para cerrar.
  bool get esperandoOk =>
      dias.any((d) => d.estado == EstadoDia.enCurso && (d.envio?.esperaOk ?? false));

  bool get hayPendientes => operaciones.isNotEmpty || fotos.isNotEmpty;

  List<FotoLocal> fotosDe(int servicioId) =>
      fotos.where((f) => f.servicioId == servicioId).toList();

  /// Un día del teléfono o, si ya no está ahí, el que se abrió desde el historial.
  DiaServicio? dia(int id) =>
      dias.where((d) => d.id == id).firstOrNull ?? _consultados[id];

  /// Días de hace más de 15 días que se abrieron desde el historial. No se guardan.
  final _consultados = <int, DiaServicio>{};

  List<Operacion> operacionesDe(int diaId) =>
      operaciones.where((o) => o.diaId == diaId).toList();

  bool gastoPorEnviar(GastoCampo gasto) => _porEnviar(gasto.operacionId);

  bool adicionalPorEnviar(AdicionalCampo adicional) => _porEnviar(adicional.operacionId);

  bool incidentePorEnviar(IncidenteCampo incidente) => _porEnviar(incidente.operacionId);

  /// El registro o su foto siguen en el teléfono.
  bool _porEnviar(String operacionId) =>
      operaciones.any((o) => o.pendiente && o.id == operacionId) ||
      fotos.any((f) => f.pendiente && f.referencia == operacionId);

  // ───────────── Sesión ─────────────

  /// Al abrir la app: si hay sesión guardada se entra directo con los datos del teléfono, haya o
  /// no señal.
  Future<void> abrir() async {
    apariencia = await almacen.dato(Dato.apariencia) ?? apariencia;
    notificarCambios = await almacen.dato(Dato.notificarCambios) != 'NO';
    notificarManana = await almacen.dato(Dato.notificarManana) != 'NO';
    if (await api.haySesion()) {
      await _leer();
      fase = Fase.lista;
      notifyListeners();
      unawaited(sincronizar());
    } else {
      fase = Fase.sinSesion;
      notifyListeners();
    }
  }

  /// Lanza [ErrorApi] o [SinConexion] para que la pantalla muestre el motivo.
  Future<void> ingresar(String usuario, String clave) async {
    final sesion = await api.ingresar(usuario.trim(), clave);
    persona = sesion.nombre;
    await almacen.ponerDato(Dato.persona, persona);
    if (sesion.debeCambiarClave) {
      fase = Fase.cambiarClave;
      notifyListeners();
      return;
    }
    await _entrar();
  }

  Future<void> cambiarClave(String actual, String nueva) async {
    await api.cambiarClave(actual, nueva);
    await _entrar();
  }

  Future<void> _entrar() async {
    await _leer();
    fase = Fase.lista;
    notifyListeners();
    await sincronizar();
  }

  /// Cierra la sesión y borra los datos del teléfono. La pantalla solo lo permite si no queda
  /// nada por enviar.
  Future<void> salir() async {
    await api.salir();
    await almacen.vaciar();
    // Los ajustes son del teléfono, no de la sesión.
    await almacen.ponerDato(Dato.apariencia, apariencia);
    await almacen.ponerDato(Dato.notificarCambios, notificarCambios ? 'SI' : 'NO');
    await almacen.ponerDato(Dato.notificarManana, notificarManana ? 'SI' : 'NO');
    for (final foto in fotos) {
      await _borrarArchivo(foto.ruta);
    }
    await copias?.limpiar(const {});
    dias = const [];
    operaciones = const [];
    fotos = const [];
    avisos = const [];
    _consultados.clear();
    sincronizadoEn = null;
    sinConexion = false;
    fase = Fase.sinSesion;
    notifyListeners();
  }

  // ───────────── Sincronización ─────────────

  /// Envía lo pendiente y descarga lo programado. Si ya hay una sincronización en marcha, se
  /// repite al terminar (para no dejar sin enviar lo que se registró mientras tanto).
  Future<void> sincronizar() async {
    if (fase != Fase.lista) return;
    if (_enUso) await _marcarUso();
    if (sincronizando) {
      _otraVez = true;
      return;
    }
    sincronizando = true;
    notifyListeners();
    try {
      do {
        _otraVez = false;
        final resultado = await _sincronizador.sincronizar();
        sinConexion = resultado == ResultadoSync.sinConexion;
        await _leer();
        if (resultado == ResultadoSync.sesionVencida) {
          // Lo pendiente queda guardado: se envía cuando la persona vuelva a ingresar.
          fase = Fase.sinSesion;
          break;
        }
      } while (_otraVez);
    } finally {
      sincronizando = false;
      notifyListeners();
    }
  }

  Future<void> _leer() async {
    final guardadas = await almacen.operaciones();
    final base = await almacen.dias();
    operaciones = guardadas;
    fotos = await almacen.fotos();
    dias = proyectar(base, guardadas, fotos);
    persona = await almacen.dato(Dato.persona) ?? persona;
    final conceptos = await almacen.dato(Dato.conceptosGasto);
    conceptosGasto = conceptos == null || conceptos.isEmpty ? const [] : conceptos.split('\n');
    avisos = avisosDeTexto(await almacen.dato(Dato.avisos));
    final ultima = await almacen.dato(Dato.sincronizadoEn);
    sincronizadoEn = ultima == null ? null : DateTime.tryParse(ultima)?.toLocal();
  }

  bool _enUso = false;

  /// La app pasó a primer plano o salió de él: la tarea de fondo solo trabaja si no está en uso.
  Future<void> ponerEnUso(bool valor) async {
    _enUso = valor;
    await _marcarUso();
  }

  Future<void> _marcarUso() =>
      almacen.ponerDato(Dato.enUso, _enUso ? _ahora().toUtc().toIso8601String() : '');

  // ───────────── Avisos y ajustes ─────────────

  Future<void> marcarAvisosLeidos() async {
    if (avisosSinLeer == 0) return;
    avisos = [for (final a in avisos) a.comoLeido()];
    await almacen.ponerDato(Dato.avisos, avisosATexto(avisos));
    notifyListeners();
  }

  Future<void> ponerNotificarCambios(bool valor) async {
    notificarCambios = valor;
    notifyListeners();
    await almacen.ponerDato(Dato.notificarCambios, valor ? 'SI' : 'NO');
  }

  Future<void> ponerNotificarManana(bool valor) async {
    notificarManana = valor;
    notifyListeners();
    await almacen.ponerDato(Dato.notificarManana, valor ? 'SI' : 'NO');
  }

  Future<void> ponerApariencia(String valor) async {
    apariencia = valor;
    notifyListeners();
    await almacen.ponerDato(Dato.apariencia, valor);
  }

  // ───────────── Acciones del técnico ─────────────

  Future<void> iniciarDia(DiaServicio dia) => _registrar(dia, TipoOperacion.iniciar);

  Future<void> cerrarDia(DiaServicio dia, {String? realizado}) => _registrar(
        dia,
        TipoOperacion.cerrarDia,
        datos: {'realizado': ?_limpio(realizado)},
      );

  /// [monto] ya validado con `normalizarMonto` («45.50»). [pagador] es `LIDER` (lo pagó él y
  /// CITEC se lo repone) o `DEPOSITO` (CITEC le depositó). El [comprobante] sube después del
  /// gasto y queda como su sustento.
  Future<void> registrarGasto(
    DiaServicio dia, {
    required String concepto,
    String? detalle,
    required String monto,
    String moneda = 'PEN',
    String? pagador,
    FotoTomada? comprobante,
  }) =>
      _registrarConFoto(
        dia,
        TipoOperacion.gasto,
        datos: {
          'concepto': concepto.trim(),
          'detalle': ?_limpio(detalle),
          'monto': monto,
          'moneda': moneda,
          'pagador': ?pagador,
        },
        foto: comprobante,
        destino: FotoLocal.gasto,
      );

  /// Agrega al informe un trabajo que la plantilla no pide y devuelve su clave, para tomarle las
  /// fotos.
  Future<String> agregarTrabajo(DiaServicio dia, String descripcion) async {
    final id = _uuid.v4();
    await _registrar(
      dia,
      TipoOperacion.punto,
      id: id,
      datos: {'descripcion': descripcion.trim()},
      // La cámara se abre enseguida: no espera al GPS, que va en cada foto.
      conPosicion: false,
    );
    return Casillero.claveDe(id);
  }

  /// Corrige lo escrito en una foto: en la cola si aún no se envía, o con un registro nuevo.
  Future<void> describirFoto(DiaServicio dia, Toma toma, String? descripcion) async {
    final id = toma.id;
    if (id == null) return;
    final texto = _limpio(descripcion);
    if (texto == toma.descripcion) return;
    if (fotos.any((f) => f.pendiente && f.id == id)) {
      await almacen.describirFoto(id, texto);
      await _leer();
      notifyListeners();
      return;
    }
    await _registrar(
      dia,
      TipoOperacion.describir,
      datos: {'foto': id, 'descripcion': texto},
      conPosicion: false,
    );
  }

  /// Corrige la descripción de un trabajo agregado.
  Future<void> describirTrabajo(DiaServicio dia, Casillero punto, String descripcion) async {
    final texto = descripcion.trim();
    if (!punto.esAgregado || texto == punto.descripcion) return;
    await _registrar(
      dia,
      TipoOperacion.describir,
      datos: {'trabajo': punto.puntoId, 'descripcion': texto},
      conPosicion: false,
    );
  }

  /// Envía el informe para el OK del analista: sale después de sus fotos.
  /// No espera al GPS, que va en cada foto: la respuesta se ve al instante.
  Future<void> enviarInforme(DiaServicio dia) =>
      _registrar(dia, TipoOperacion.enviarInforme, conPosicion: false);

  /// Sin señal: [analista] dio el OK por teléfono. Permite cerrar; en el sistema lo confirma después.
  Future<void> validarInternamente(DiaServicio dia, String analista) => _registrar(
        dia,
        TipoOperacion.okInterno,
        datos: {'analista': analista.trim()},
        conPosicion: false,
      );

  /// El archivo de una foto del informe si está en el teléfono: por enviar o ya enviada.
  File? archivoDe(Toma toma) {
    final id = toma.id;
    if (id == null) return null;
    final local = fotos.where((f) => f.id == id).firstOrNull;
    if (local != null) return File(local.ruta);
    final copia = copias?.archivo(id);
    return copia != null && copia.existsSync() ? copia : null;
  }

  /// Pide al servidor una foto que no está en el teléfono y la deja guardada. Lanza [ErrorApi],
  /// [SinConexion] o [SesionVencida].
  Future<Uint8List> traerFoto(Toma toma) async {
    final bytes = await api.traerFoto(toma.adjuntoId!);
    if (toma.id != null) await copias?.guardar(toma.id!, bytes);
    return bytes;
  }

  /// Busca en todo lo que la persona hizo. Lanza [ErrorApi], [SinConexion] o [SesionVencida].
  Future<PaginaHistorial> buscarHistorial({String q = '', int pagina = 1}) =>
      api.historial(q: q, pagina: pagina);

  /// Deja listo un día del historial para verlo con [dia]: si no está en el teléfono, lo pide.
  Future<void> abrirDelHistorial(int id) async {
    if (dia(id) != null) return;
    _consultados[id] = (await api.delHistorial(id)).comoConsulta();
  }

  /// Informa un trabajo fuera de lo cotizado, con su foto de sustento. [cantidad] ya validada con
  /// `normalizarCantidad`. La oficina lo autoriza o lo rechaza.
  Future<void> registrarAdicional(
    DiaServicio dia, {
    required String descripcion,
    required String cantidad,
    required FotoTomada foto,
  }) =>
      _registrarConFoto(
        dia,
        TipoOperacion.adicional,
        datos: {'descripcion': descripcion.trim(), 'cantidad': cantidad},
        foto: foto,
        destino: FotoLocal.reporte,
      );

  /// Reporta un incidente, con foto si la hay.
  Future<void> reportarIncidente(
    DiaServicio dia, {
    required String descripcion,
    FotoTomada? foto,
  }) =>
      _registrarConFoto(
        dia,
        TipoOperacion.incidente,
        datos: {'descripcion': descripcion.trim()},
        foto: foto,
        destino: FotoLocal.reporte,
      );

  /// Cierra el día sin haberlo ejecutado. [resultado] es [TipoOperacion.noEjecutado] o
  /// [TipoOperacion.reprogramar]: la oficina decide la nueva fecha o la anulación.
  Future<void> informarSinEjecutar(
    DiaServicio dia, {
    required String resultado,
    required String motivo,
  }) =>
      _registrar(dia, resultado, datos: {'motivo': motivo.trim()});

  /// Guarda un registro y, si tiene, la foto que lo sustenta (sube después de él).
  Future<void> _registrarConFoto(
    DiaServicio dia,
    String tipo, {
    required Map<String, dynamic> datos,
    required FotoTomada? foto,
    required String destino,
  }) async {
    final id = _uuid.v4();
    await _registrar(dia, tipo, id: id, datos: datos, enviar: foto == null);
    if (foto != null) {
      await almacen.agregarFoto(FotoLocal(
        id: _uuid.v4(),
        servicioId: dia.servicioId,
        diaId: dia.id,
        plantillaItemId: 0,
        tanqueId: null,
        ruta: foto.ruta,
        tomadaEn: foto.tomadaEn,
        bytes: foto.bytes,
        latitud: foto.latitud,
        longitud: foto.longitud,
        destino: destino,
        referencia: id,
      ));
      await _leer();
      notifyListeners();
      unawaited(sincronizar());
    }
  }

  /// Posición actual del teléfono, o `null` si no se pudo obtener.
  Future<Posicion?> ubicar() async {
    try {
      return await _ubicar();
    } on Object {
      return null;
    }
  }

  /// Guarda en la cola una foto de un punto del informe y trata de subirla. Con [reemplazaA] ocupa
  /// el lugar de la anterior.
  Future<void> registrarFoto(
    DiaServicio dia,
    Casillero punto,
    FotoTomada foto, {
    String? momento,
    String? descripcion,
    String? reemplazaA,
  }) async {
    await almacen.agregarFoto(FotoLocal(
      id: _uuid.v4(),
      servicioId: dia.servicioId,
      diaId: dia.id,
      plantillaItemId: punto.plantillaItemId ?? 0,
      tanqueId: punto.tanqueId,
      momento: punto.llevaMomento ? momento : null,
      ruta: foto.ruta,
      tomadaEn: foto.tomadaEn,
      bytes: foto.bytes,
      latitud: foto.latitud,
      longitud: foto.longitud,
      destino: punto.esAgregado ? FotoLocal.punto : FotoLocal.casillero,
      referencia: punto.puntoId,
      descripcion: _limpio(descripcion),
      reemplazaA: reemplazaA,
    ));
    await _leer();
    notifyListeners();
    unawaited(sincronizar());
  }

  /// El video no se sube: se marca que se grabó.
  Future<void> marcarVideo(DiaServicio dia, Casillero casillero, {required bool grabado}) =>
      _registrar(dia, TipoOperacion.video, datos: {
        'plantillaItemId': casillero.plantillaItemId,
        'tanqueId': casillero.tanqueId,
        'verificado': grabado,
      });

  /// Quita una foto que el servidor rechazó (la persona ya leyó el motivo).
  Future<void> descartarFoto(FotoLocal foto) async {
    await almacen.quitarFoto(foto.id);
    await _borrarArchivo(foto.ruta);
    await _leer();
    notifyListeners();
  }

  static Future<void> _borrarArchivo(String ruta) async {
    try {
      await File(ruta).delete();
    } on FileSystemException {
      // Ya no estaba.
    }
  }

  /// Quita de la cola una operación que el servidor rechazó (la persona ya la leyó).
  Future<void> descartar(Operacion operacion) async {
    await almacen.quitarOperacion(operacion.id);
    await _leer();
    notifyListeners();
  }

  /// Guarda la acción en el teléfono (queda hecha aunque no haya señal) y trata de enviarla.
  Future<void> _registrar(
    DiaServicio dia,
    String tipo, {
    String? id,
    Map<String, dynamic> datos = const {},
    bool enviar = true,
    bool conPosicion = true,
  }) async {
    final momento = _ahora();
    Posicion? posicion;
    try {
      if (conPosicion) posicion = await _ubicar();
    } on Object {
      // El GPS es un dato de apoyo: sin él la acción se registra igual.
    }
    await almacen.agregarOperacion(Operacion(
      id: id ?? _uuid.v4(),
      tipo: tipo,
      servicioId: dia.servicioId,
      diaId: dia.id,
      ocurridoEn: momento,
      latitud: posicion?.latitud,
      longitud: posicion?.longitud,
      datos: datos,
    ));
    await _leer();
    notifyListeners();
    if (enviar) unawaited(sincronizar());
  }

  static String? _limpio(String? texto) {
    final limpio = texto?.trim() ?? '';
    return limpio.isEmpty ? null : limpio;
  }
}
