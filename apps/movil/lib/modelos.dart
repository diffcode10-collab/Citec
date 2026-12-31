import 'dart:convert';

/// Estados de un día de servicio, tal como los maneja el servidor.
abstract final class EstadoDia {
  static const programado = 'PROGRAMADO';
  static const enCurso = 'EN_CURSO';
  static const ejecutado = 'EJECUTADO';
}

/// Tipos de operación que la app envía (`POST /campo/operaciones`).
abstract final class TipoOperacion {
  static const iniciar = 'INICIAR';
  static const cerrarDia = 'CERRAR_DIA';
  static const gasto = 'GASTO';
  static const video = 'VIDEO';

  /// Trabajo que el técnico agrega al informe porque la plantilla no lo pide.
  static const punto = 'PUNTO';

  /// Corrige lo escrito en una foto ya enviada o en un trabajo agregado.
  static const describir = 'DESCRIBIR';
  /// Envía el informe para el OK del analista (REQ-151).
  static const enviarInforme = 'ENVIAR_INFORME';

  /// Sin señal: el analista dio el OK por teléfono.
  static const okInterno = 'OK_INTERNO';
  static const adicional = 'ADICIONAL';
  static const incidente = 'INCIDENTE';
  static const noEjecutado = 'NO_EJECUTADO';
  static const reprogramar = 'REPROGRAMAR';

  /// Lo que vale para todos los días del servicio, no solo para el día en que se registró.
  static const delServicio = {video, punto, describir, adicional, incidente};

  static String nombre(String tipo) => switch (tipo) {
        punto => 'Trabajo agregado',
        describir => 'Descripción corregida',
        enviarInforme => 'Envío del informe',
        okInterno => 'OK dado sin señal',
        adicional => 'Adicional',
        incidente => 'Incidente',
        noEjecutado => 'Cierre como no ejecutado',
        reprogramar => 'Pedido de reprogramar',
        video => 'Video marcado',
        iniciar => 'Inicio del día',
        cerrarDia => 'Cierre del día',
        gasto => 'Gasto',
        _ => tipo,
      };
}

/// Envío del informe de un día y el OK del analista. Sin ese OK no se cierra el día desde la app.
class EnvioInforme {
  const EnvioInforme({
    required this.estado,
    required this.enviadoEn,
    this.enviadoPor,
    this.okInternoDe,
    this.resueltoPor,
    this.resueltoEn,
    this.nota,
  });

  factory EnvioInforme.deJson(Map<String, dynamic> j) {
    DateTime? fecha(Object? v) => v is String ? DateTime.tryParse(v)?.toLocal() : null;
    return EnvioInforme(
      estado: j['estado'] as String,
      enviadoEn: fecha(j['enviadoEn']) ?? DateTime.now(),
      enviadoPor: j['enviadoPor'] as String?,
      okInternoDe: j['okInternoDe'] as String?,
      resueltoPor: j['resueltoPor'] as String?,
      resueltoEn: fecha(j['resueltoEn']),
      nota: j['nota'] as String?,
    );
  }

  static const enviado = 'ENVIADO';
  static const conOk = 'APROBADO';
  static const porCorregir = 'DEVUELTO';

  final String estado;
  final DateTime enviadoEn;

  /// Quién lo envió (vacío mientras no sale del teléfono).
  final String? enviadoPor;

  /// Analista que dio el OK por teléfono, sin señal.
  final String? okInternoDe;
  final String? resueltoPor;
  final DateTime? resueltoEn;

  /// Qué hay que corregir, si lo devolvieron.
  final String? nota;

  bool get aprobado => estado == conOk;
  bool get devuelto => estado == porCorregir;

  /// Ya se puede cerrar: con el OK en el sistema o con el que se dio sin señal.
  bool get tieneOk => aprobado || (!devuelto && okInternoDe != null);

  bool get esperaOk => !devuelto && !tieneOk;

  EnvioInforme conOkInterno(String analista) => EnvioInforme(
        estado: estado,
        enviadoEn: enviadoEn,
        enviadoPor: enviadoPor,
        okInternoDe: analista,
      );

  static EnvioInforme nuevo(DateTime cuando) => EnvioInforme(estado: enviado, enviadoEn: cuando);

  Map<String, dynamic> aJson() => {
        'estado': estado,
        'enviadoEn': enviadoEn.toUtc().toIso8601String(),
        'enviadoPor': enviadoPor,
        'okInternoDe': okInternoDe,
        'resueltoPor': resueltoPor,
        'resueltoEn': resueltoEn?.toUtc().toIso8601String(),
        'nota': nota,
      };
}

/// Incidente que la cuadrilla reportó en el servicio.
class IncidenteCampo {
  const IncidenteCampo({
    required this.operacionId,
    required this.descripcion,
    required this.ocurridoEn,
    this.por,
  });

  final String operacionId;
  final String descripcion;
  final DateTime ocurridoEn;

  /// Quién lo reportó (vacío mientras no se envía).
  final String? por;

  factory IncidenteCampo.deJson(Map<String, dynamic> j) => IncidenteCampo(
        operacionId: j['operacionId'] as String,
        descripcion: j['descripcion'] as String,
        ocurridoEn: DateTime.parse(j['ocurridoEn'] as String).toLocal(),
        por: j['por'] as String?,
      );

  Map<String, dynamic> aJson() => {
        'operacionId': operacionId,
        'descripcion': descripcion,
        'ocurridoEn': ocurridoEn.toUtc().toIso8601String(),
        'por': por,
      };
}

/// Lo que el líder informó al no poder ejecutar el día. La oficina decide qué sigue.
class SinEjecutar {
  const SinEjecutar({required this.resultado, required this.motivo});

  /// [TipoOperacion.noEjecutado] o [TipoOperacion.reprogramar].
  final String resultado;
  final String motivo;

  bool get porReprogramar => resultado == TipoOperacion.reprogramar;

  factory SinEjecutar.deJson(Map<String, dynamic> j) =>
      SinEjecutar(resultado: j['resultado'] as String, motivo: j['motivo'] as String);

  Map<String, dynamic> aJson() => {'resultado': resultado, 'motivo': motivo};
}

/// Gasto que el líder registró desde la app.
class GastoCampo {
  const GastoCampo({
    required this.operacionId,
    required this.descripcion,
    required this.monto,
    required this.moneda,
  });

  final String operacionId;
  final String descripcion;

  /// Monto como texto con dos decimales («45.50»): el dinero no se maneja como `double`.
  final String monto;
  final String moneda;

  factory GastoCampo.deJson(Map<String, dynamic> j) => GastoCampo(
        operacionId: (j['operacionId'] ?? '') as String,
        descripcion: j['descripcion'] as String,
        monto: j['monto'] as String,
        moneda: j['moneda'] as String,
      );

  Map<String, dynamic> aJson() => {
        'operacionId': operacionId,
        'descripcion': descripcion,
        'monto': monto,
        'moneda': moneda,
      };

  String get montoConSimbolo => '${moneda == 'USD' ? 'US\$' : 'S/'} $monto';
}

/// Lo que la oficina decidió sobre un adicional informado desde la app.
abstract final class EstadoAdicional {
  static const pendiente = 'PENDIENTE';
  static const autorizado = 'AUTORIZADO';
  static const rechazado = 'RECHAZADO';
}

/// Trabajo fuera de lo cotizado que se informó desde campo. La oficina lo autoriza o lo rechaza.
class AdicionalCampo {
  const AdicionalCampo({
    required this.operacionId,
    required this.descripcion,
    required this.cantidad,
    this.estado = EstadoAdicional.pendiente,
    this.respuesta,
    this.por,
  });

  final String operacionId;
  final String descripcion;
  final String cantidad;
  final String estado;

  /// Motivo de la oficina si no procedió.
  final String? respuesta;

  /// Quién lo informó (vacío mientras no se envía).
  final String? por;

  factory AdicionalCampo.deJson(Map<String, dynamic> j) => AdicionalCampo(
        operacionId: j['operacionId'] as String,
        descripcion: j['descripcion'] as String,
        cantidad: j['cantidad'] as String,
        estado: j['estado'] as String,
        respuesta: j['respuesta'] as String?,
        por: j['por'] as String?,
      );

  Map<String, dynamic> aJson() => {
        'operacionId': operacionId,
        'descripcion': descripcion,
        'cantidad': cantidad,
        'estado': estado,
        'respuesta': respuesta,
        'por': por,
      };
}

/// Cómo se llena un punto del informe.
abstract final class ModoCasillero {
  static const foto = 'FOTO';
  static const antesDespues = 'ANTES_DESPUES';
  static const video = 'VIDEO';

  /// Trabajo que agregó un técnico: lleva las fotos que hagan falta.
  static const libre = 'LIBRE';
}

/// Momento de una foto en un casillero de «antes y después».
abstract final class Momento {
  static const antes = 'ANTES';
  static const despues = 'DESPUES';
}

/// Lo más que se puede escribir en una foto (igual que en el servidor).
const maximoDescripcionFoto = 500;

/// «Antes», «Después» o nada.
String? nombreDeMomento(String? momento) => switch (momento) {
      Momento.antes => 'Antes',
      Momento.despues => 'Después',
      _ => null,
    };

/// Una foto del informe: la que ya llegó al servidor o la que espera subirse.
class Toma {
  const Toma({
    required this.id,
    this.adjuntoId,
    this.momento,
    this.descripcion,
    this.por,
    this.tomadaEn,
    this.diaId,
    this.aprobada = false,
  });

  /// Operación que la subió. Vacío: la agregó la oficina, y desde la app no se vuelve a tomar.
  final String? id;

  /// Con qué se pide la imagen al servidor (vacío mientras no se envía).
  final int? adjuntoId;
  final String? momento;

  /// Lo que se escribió en la foto.
  final String? descripcion;

  /// Quién la tomó (vacío mientras no se envía).
  final String? por;
  final DateTime? tomadaEn;

  /// Día de trabajo en que se tomó. Vacío: la agregó la oficina.
  final int? diaId;

  /// El analista ya dio el OK a su día: la foto queda como está.
  final bool aprobada;

  /// Se puede describir o volver a tomar desde la app.
  bool get sePuedeCambiar => id != null && !aprobada;

  factory Toma.deJson(Map<String, dynamic> j) => Toma(
        id: j['operacionId'] as String?,
        adjuntoId: j['adjuntoId'] as int?,
        momento: j['momento'] as String?,
        descripcion: j['descripcion'] as String?,
        por: j['por'] as String?,
        tomadaEn: DateTime.tryParse((j['tomadaEn'] ?? '') as String)?.toLocal(),
        diaId: j['diaId'] as int?,
        aprobada: j['aprobado'] == true,
      );

  Map<String, dynamic> aJson() => {
        'operacionId': id,
        'adjuntoId': adjuntoId,
        'momento': momento,
        'descripcion': descripcion,
        'por': por,
        'tomadaEn': tomadaEn?.toUtc().toIso8601String(),
        'diaId': diaId,
        'aprobado': aprobada,
      };

  Toma describir(String? texto) => Toma(
        id: id,
        adjuntoId: adjuntoId,
        momento: momento,
        descripcion: texto,
        por: por,
        tomadaEn: tomadaEn,
        diaId: diaId,
        aprobada: aprobada,
      );
}

/// Un punto del informe: lo que la plantilla de la actividad pide fotografiar o un trabajo que
/// agregó un técnico, con lo que ya se tomó (enviado o por enviar).
class Casillero {
  const Casillero({
    required this.clave,
    required int this.plantillaItemId,
    required this.tanqueId,
    required this.descripcion,
    required this.modo,
    required this.fotosMinimas,
    required this.obligatorio,
    this.tomas = const [],
    this.verificado = false,
  })  : puntoId = null,
        aprobado = false;

  /// Trabajo que la plantilla no pide. [puntoId] es la operación que lo agregó.
  const Casillero.agregado({
    required String this.puntoId,
    required this.descripcion,
    this.tomas = const [],
    this.aprobado = false,
  })  : clave = '$_prefijo$puntoId',
        plantillaItemId = null,
        tanqueId = null,
        modo = ModoCasillero.libre,
        fotosMinimas = 1,
        obligatorio = false,
        verificado = false;

  static const _prefijo = 'punto:';

  /// Clave de un trabajo agregado por la operación [puntoId].
  static String claveDe(String puntoId) => '$_prefijo$puntoId';

  final String clave;
  final int? plantillaItemId;
  final int? tanqueId;
  final String? puntoId;
  final String descripcion;
  final String modo;
  final int fotosMinimas;
  final bool obligatorio;
  final List<Toma> tomas;

  /// Solo para video: se marcó que se grabó.
  final bool verificado;

  /// Solo en un trabajo agregado: el analista ya dio el OK al día en que se agregó, y lo escrito
  /// queda como está.
  final bool aprobado;

  bool get esAgregado => puntoId != null;
  bool get esVideo => modo == ModoCasillero.video;
  bool get esAntesDespues => modo == ModoCasillero.antesDespues;

  /// Sus fotos pueden ser de «antes» o de «después». En un trabajo agregado es opcional.
  bool get llevaMomento => esAntesDespues || esAgregado;

  /// Fotos del punto (todas), y cuántas son de «antes» y de «después».
  int get fotos => tomas.length;
  int get antes => tomas.where((t) => t.momento == Momento.antes).length;
  int get despues => tomas.where((t) => t.momento == Momento.despues).length;

  /// Fotos subidas desde la oficina, sin indicar si son de antes o de después.
  int get _sinMomento => fotos - antes - despues;
  bool get tieneAntes => antes > 0 || _sinMomento > 0;
  bool get tieneDespues => despues > 0 || _sinMomento > (antes > 0 ? 0 : 1);

  bool get completo => switch (modo) {
        ModoCasillero.video => verificado,
        ModoCasillero.antesDespues => tieneAntes && tieneDespues,
        _ => fotos >= (fotosMinimas < 1 ? 1 : fotosMinimas),
      };

  /// El momento que toca fotografiar ahora (`null` si el punto no es de antes y después).
  String? get momentoQueFalta =>
      !esAntesDespues ? null : (tieneAntes ? Momento.despues : Momento.antes);

  static List<Toma> _tomas(Map<String, dynamic> j) => [
        for (final t in (j['tomas'] ?? const <dynamic>[]) as List)
          Toma.deJson(t as Map<String, dynamic>),
      ];

  factory Casillero.deJson(Map<String, dynamic> j) => Casillero(
        clave: j['clave'] as String,
        plantillaItemId: j['plantillaItemId'] as int,
        tanqueId: j['tanqueId'] as int?,
        descripcion: j['descripcion'] as String,
        modo: j['modo'] as String,
        fotosMinimas: (j['fotosMinimas'] ?? 1) as int,
        obligatorio: j['obligatorio'] != false,
        tomas: _tomas(j),
        verificado: j['verificado'] == true,
      );

  factory Casillero.agregadoDeJson(Map<String, dynamic> j) => Casillero.agregado(
        puntoId: j['operacionId'] as String,
        descripcion: j['descripcion'] as String,
        tomas: _tomas(j),
        aprobado: j['aprobado'] == true,
      );

  Map<String, dynamic> aJson() => {
        if (esAgregado) ...{'operacionId': puntoId, 'aprobado': aprobado},
        if (!esAgregado) ...{
          'clave': clave,
          'plantillaItemId': plantillaItemId,
          'tanqueId': tanqueId,
          'modo': modo,
          'fotosMinimas': fotosMinimas,
          'obligatorio': obligatorio,
          'verificado': verificado,
        },
        'descripcion': descripcion,
        'tomas': [for (final t in tomas) t.aJson()],
      };

  Casillero con({List<Toma>? tomas, bool? verificado, String? descripcion}) => esAgregado
      ? Casillero.agregado(
          puntoId: puntoId!,
          descripcion: descripcion ?? this.descripcion,
          tomas: tomas ?? this.tomas,
          aprobado: aprobado,
        )
      : Casillero(
          clave: clave,
          plantillaItemId: plantillaItemId!,
          tanqueId: tanqueId,
          descripcion: this.descripcion,
          modo: modo,
          fotosMinimas: fotosMinimas,
          obligatorio: obligatorio,
          tomas: tomas ?? this.tomas,
          verificado: verificado ?? this.verificado,
        );
}

/// Foto tomada con la app que espera subirse (o que el servidor rechazó). El archivo vive en el
/// almacenamiento privado de la app hasta que el servidor confirma que la recibió.
class FotoLocal {
  const FotoLocal({
    required this.id,
    required this.servicioId,
    required this.diaId,
    required this.plantillaItemId,
    required this.tanqueId,
    required this.ruta,
    required this.tomadaEn,
    required this.bytes,
    this.momento,
    this.latitud,
    this.longitud,
    this.estado = EstadoOperacion.pendiente,
    this.error,
    this.destino = casillero,
    this.referencia,
    this.descripcion,
    this.reemplazaA,
  });

  /// Destinos de una foto: un punto del informe (de la plantilla o agregado), el comprobante de un
  /// gasto o el sustento de un reporte (adicional, incidente).
  static const casillero = 'CASILLERO';
  static const punto = 'PUNTO';
  static const gasto = 'GASTO';
  static const reporte = 'REPORTE';

  /// A qué pertenece la foto.
  final String destino;

  /// Fuera de la plantilla: el id de la operación que registró el trabajo, el gasto o el reporte.
  final String? referencia;

  /// Lo que se ve o se hizo, como lo escribió el técnico.
  final String? descripcion;

  /// La foto que esta reemplaza: la anterior sale del informe.
  final String? reemplazaA;

  bool get esComprobante => destino == gasto;

  /// Es del informe del servicio (no acompaña a un gasto ni a un reporte).
  bool get esDelInforme => destino == casillero || destino == punto;

  /// UUID generado en el teléfono: el servidor no guarda dos veces la misma foto.
  final String id;
  final int servicioId;
  final int diaId;
  final int plantillaItemId;
  final int? tanqueId;
  final String? momento;
  final String ruta;
  final DateTime tomadaEn;
  final int bytes;
  final double? latitud;
  final double? longitud;
  final String estado;
  final String? error;

  bool get pendiente => estado == EstadoOperacion.pendiente;
  bool get rechazada => estado == EstadoOperacion.rechazada;

  bool esDe(Casillero punto) => punto.esAgregado
      ? destino == FotoLocal.punto && referencia == punto.puntoId
      : destino == casillero &&
          plantillaItemId == punto.plantillaItemId &&
          tanqueId == punto.tanqueId;

  /// La misma foto, como parte del informe.
  Toma get toma => Toma(
        id: id,
        momento: momento,
        descripcion: descripcion,
        tomadaEn: tomadaEn,
        diaId: diaId,
      );

  /// Campos del formulario que espera `POST /campo/fotos` (el archivo va aparte).
  Map<String, String> aEnvio() => {
        'id': id,
        'servicioId': '$servicioId',
        'diaId': '$diaId',
        if (destino == casillero)
          'plantillaItemId': '$plantillaItemId'
        else ...{'destino': destino, 'referencia': ?referencia},
        if (tanqueId != null) 'tanqueId': '$tanqueId',
        'momento': ?momento,
        'descripcion': ?descripcion,
        'reemplazaA': ?reemplazaA,
        'ocurridoEn': tomadaEn.toUtc().toIso8601String(),
        if (latitud != null) 'latitud': '$latitud',
        if (longitud != null) 'longitud': '$longitud',
      };

  FotoLocal con({required String estado, String? error}) =>
      _copia(estado: estado, error: error, descripcion: descripcion);

  FotoLocal conDescripcion(String? texto) =>
      _copia(estado: estado, error: error, descripcion: texto);

  FotoLocal _copia({required String estado, String? error, String? descripcion}) => FotoLocal(
        id: id,
        servicioId: servicioId,
        diaId: diaId,
        plantillaItemId: plantillaItemId,
        tanqueId: tanqueId,
        momento: momento,
        ruta: ruta,
        tomadaEn: tomadaEn,
        bytes: bytes,
        latitud: latitud,
        longitud: longitud,
        estado: estado,
        error: error,
        destino: destino,
        referencia: referencia,
        descripcion: descripcion,
        reemplazaA: reemplazaA,
      );
}

/// Foto recién tomada con la cámara de la app, ya sellada y guardada en el teléfono.
typedef FotoTomada = ({
  String ruta,
  int bytes,
  DateTime tomadaEn,
  double? latitud,
  double? longitud,
});

class Integrante {
  const Integrante({required this.nombre, required this.esLider, this.telefono});

  final String nombre;
  final bool esLider;
  final String? telefono;

  factory Integrante.deJson(Map<String, dynamic> j) => Integrante(
        nombre: j['nombre'] as String,
        esLider: j['esLider'] == true,
        telefono: j['telefono'] as String?,
      );
}

class Tanque {
  const Tanque({
    required this.serie,
    required this.capacidadGal,
    required this.delServicio,
    this.fabricante,
  });

  final String serie;
  final String capacidadGal;
  final String? fabricante;
  final bool delServicio;

  factory Tanque.deJson(Map<String, dynamic> j) => Tanque(
        serie: j['serie'] as String,
        capacidadGal: j['capacidadGal'] as String,
        fabricante: j['fabricante'] as String?,
        delServicio: j['delServicio'] == true,
      );
}

/// Un día de servicio donde la persona está asignada, con todo lo necesario para trabajar sin señal.
///
/// Guarda el JSON del servidor tal cual y expone lo que la app usa. Es inmutable: las acciones del
/// técnico producen una copia con [con].
class DiaServicio {
  DiaServicio(Map<String, dynamic> json) : _j = Map.unmodifiable(json);

  factory DiaServicio.deTexto(String texto) =>
      DiaServicio(jsonDecode(texto) as Map<String, dynamic>);

  final Map<String, dynamic> _j;

  Map<String, dynamic> get _servicio => _j['servicio'] as Map<String, dynamic>;
  Map<String, dynamic> get _instalacion => _j['instalacion'] as Map<String, dynamic>;

  int get id => _j['id'] as int;
  int get numero => _j['numero'] as int;
  int get total => (_j['total'] ?? 1) as int;

  /// Fecha programada, `AAAA-MM-DD`.
  String get fecha => _j['fecha'] as String;
  String? get horaInicio => _j['horaInicio'] as String?;
  String? get horaFin => _j['horaFin'] as String?;
  String get estado => _j['estado'] as String;
  DateTime? get inicioReal => _fecha(_j['inicioReal']);
  DateTime? get finReal => _fecha(_j['finReal']);
  String? get realizado => _j['realizado'] as String?;
  String? get bloqueo => _j['bloqueo'] as String?;
  String? get bloqueoCodigo => _j['bloqueoCodigo'] as String?;
  String? get cuadrilla => _j['cuadrilla'] as String?;
  String? get vehiculo => _j['vehiculo'] as String?;

  int get servicioId => _servicio['id'] as int;
  String get codigoActa => _servicio['codigoActa'] as String;
  String get actividad => _servicio['actividad'] as String;
  String? get indicaciones => _texto(_servicio['indicaciones']);
  String? get observacionesServicio => _texto(_servicio['observaciones']);
  String? get condicionHoraria => _servicio['condicionHoraria'] as String?;
  String? get fechaLimite => _servicio['fechaLimite'] as String?;

  String get numeroInstalacion => _instalacion['numero'] as String;
  String get cliente => _instalacion['razonSocial'] as String;
  String? get direccion => _texto(_instalacion['direccion']);
  String? get distrito => _texto(_instalacion['distrito']);
  String? get provincia => _texto(_instalacion['provincia']);
  double? get latitud => (_instalacion['latitud'] as num?)?.toDouble();
  double? get longitud => (_instalacion['longitud'] as num?)?.toDouble();
  String? get enlaceMapa => _texto(_instalacion['enlaceMapa']);
  String? get contactoNombre => _texto(_instalacion['contactoNombre']);
  String? get contactoTelefono => _texto(_instalacion['contactoTelefono']);
  String? get observacionesInstalacion => _texto(_instalacion['observaciones']);

  List<Tanque> get tanques => _lista(_instalacion['tanques'], Tanque.deJson);
  List<Integrante> get personal => _lista(_j['personal'], Integrante.deJson);
  List<GastoCampo> get gastos => _lista(_j['gastos'], GastoCampo.deJson);

  /// El líder mueve el día y registra gastos; el informe lo llena cualquiera de la cuadrilla.
  bool get soyLider => _j['soyLider'] != false;

  /// Lo que pide la plantilla de informe de la actividad (vacío si no tiene).
  List<Casillero> get casilleros => _lista(_j['fotos'], Casillero.deJson);

  /// Trabajos que los técnicos agregaron al informe.
  List<Casillero> get puntos => _lista(_j['puntos'], Casillero.agregadoDeJson);

  /// Todo el informe, en su orden. Vale para todos los días del servicio, igual que los adicionales
  /// y los incidentes.
  List<Casillero> get informe => [...casilleros, ...puntos];

  List<AdicionalCampo> get adicionales => _lista(_j['adicionales'], AdicionalCampo.deJson);

  List<IncidenteCampo> get incidentes => _lista(_j['incidentes'], IncidenteCampo.deJson);

  /// El líder informó que este día no se ejecutó o que hay que reprogramarlo, y la oficina aún no
  /// lo resuelve.
  SinEjecutar? get sinEjecutar {
    final valor = _j['sinEjecutar'];
    return valor is Map<String, dynamic> ? SinEjecutar.deJson(valor) : null;
  }

  /// El último envío del informe desde este día (`null` si no se envió).
  EnvioInforme? get envio {
    final valor = _j['informe'];
    return valor is Map<String, dynamic> ? EnvioInforme.deJson(valor) : null;
  }

  /// Quienes pueden dar el OK en la base del servicio.
  List<String> get analistas => [
        if (_j['analistas'] case final List<dynamic> nombres)
          for (final nombre in nombres) nombre as String,
      ];

  bool get esUltimoDia => numero >= total;

  /// Viene del historial, de hace más de 15 días: se consulta, pero ya no se le agrega nada.
  bool get soloConsulta => _j['consulta'] == true;

  DiaServicio comoConsulta() => DiaServicio({..._j, 'consulta': true});

  /// «el día 1» o «el servicio», según dure varios días o uno.
  String get nombreCorto => total > 1 ? 'el día $numero' : 'el servicio';

  /// Tiene al menos una foto de este día. Las que agregó la oficina valen para cualquiera.
  bool get tieneFotosDelDia =>
      informe.any((c) => c.tomas.any((t) => t.diaId == null || t.diaId == id));

  bool get tieneUbicacion => (latitud != null && longitud != null) || enlaceMapa != null;

  /// Distrito y provincia, sin repetir («Lima» y no «Lima, Lima»).
  String? get zona {
    final partes = <String>{?distrito, ?provincia}.toList();
    return partes.isEmpty ? null : partes.join(', ');
  }

  String? get horario {
    if (horaInicio == null) return null;
    return horaFin == null ? horaInicio : '$horaInicio – $horaFin';
  }

  /// Copia con cambios. Para borrar el bloqueo se pasa `sinBloqueo: true`; [sinEjecutar] devuelve el
  /// día a programado, sin hora de inicio.
  DiaServicio con({
    String? estado,
    DateTime? inicioReal,
    DateTime? finReal,
    String? realizado,
    List<GastoCampo>? gastos,
    List<Casillero>? casilleros,
    List<Casillero>? puntos,
    List<AdicionalCampo>? adicionales,
    List<IncidenteCampo>? incidentes,
    SinEjecutar? sinEjecutar,
    EnvioInforme? envio,
    bool sinBloqueo = false,
  }) {
    final copia = Map<String, dynamic>.from(_j);
    if (estado != null) copia['estado'] = estado;
    if (inicioReal != null) copia['inicioReal'] = inicioReal.toUtc().toIso8601String();
    if (finReal != null) copia['finReal'] = finReal.toUtc().toIso8601String();
    if (realizado != null) copia['realizado'] = realizado;
    if (gastos != null) copia['gastos'] = [for (final g in gastos) g.aJson()];
    if (casilleros != null) copia['fotos'] = [for (final c in casilleros) c.aJson()];
    if (puntos != null) copia['puntos'] = [for (final p in puntos) p.aJson()];
    if (adicionales != null) copia['adicionales'] = [for (final a in adicionales) a.aJson()];
    if (incidentes != null) copia['incidentes'] = [for (final i in incidentes) i.aJson()];
    if (envio != null) copia['informe'] = envio.aJson();
    if (sinEjecutar != null) {
      copia['sinEjecutar'] = sinEjecutar.aJson();
      copia['estado'] = EstadoDia.programado;
      copia['inicioReal'] = null;
    } else if (estado != null) {
      // Si el día vuelve a avanzar, lo informado antes ya no aplica.
      copia['sinEjecutar'] = null;
    }
    if (sinBloqueo) {
      copia['bloqueo'] = null;
      copia['bloqueoCodigo'] = null;
    }
    return DiaServicio(copia);
  }

  String aTexto() => jsonEncode(_j);

  static DateTime? _fecha(Object? valor) =>
      valor is String ? DateTime.tryParse(valor)?.toLocal() : null;

  static String? _texto(Object? valor) {
    if (valor is! String) return null;
    final limpio = valor.trim();
    return limpio.isEmpty ? null : limpio;
  }

  static List<T> _lista<T>(Object? valor, T Function(Map<String, dynamic>) crear) => [
        if (valor is List)
          for (final item in valor) crear(item as Map<String, dynamic>),
      ];
}

/// Estado de una operación en la cola del teléfono. Las aplicadas se quitan de la cola.
abstract final class EstadoOperacion {
  static const pendiente = 'PENDIENTE';
  static const rechazada = 'RECHAZADA';
}

/// Acción del técnico que espera enviarse al servidor (o que el servidor rechazó).
class Operacion {
  const Operacion({
    required this.id,
    required this.tipo,
    required this.servicioId,
    required this.diaId,
    required this.ocurridoEn,
    this.latitud,
    this.longitud,
    this.datos = const {},
    this.estado = EstadoOperacion.pendiente,
    this.error,
  });

  /// UUID generado en el teléfono: el servidor no aplica dos veces la misma operación.
  final String id;
  final String tipo;
  final int servicioId;
  final int diaId;
  final DateTime ocurridoEn;
  final double? latitud;
  final double? longitud;
  final Map<String, dynamic> datos;
  final String estado;
  final String? error;

  bool get pendiente => estado == EstadoOperacion.pendiente;
  bool get rechazada => estado == EstadoOperacion.rechazada;

  /// Cuerpo que espera el servidor.
  Map<String, dynamic> aEnvio() => {
        'id': id,
        'tipo': tipo,
        'servicioId': servicioId,
        'diaId': diaId,
        'ocurridoEn': ocurridoEn.toUtc().toIso8601String(),
        if (latitud != null) 'latitud': latitud,
        if (longitud != null) 'longitud': longitud,
        'datos': datos,
      };

  Operacion con({String? estado, String? error}) => Operacion(
        id: id,
        tipo: tipo,
        servicioId: servicioId,
        diaId: diaId,
        ocurridoEn: ocurridoEn,
        latitud: latitud,
        longitud: longitud,
        datos: datos,
        estado: estado ?? this.estado,
        error: error ?? this.error,
      );
}

/// Resultado que el servidor devuelve por cada operación enviada.
class ResultadoOperacion {
  const ResultadoOperacion({required this.id, required this.estado, this.error});

  final String id;

  /// `APLICADA`, `RECHAZADA` o `PENDIENTE` (fallo temporal: se reenvía).
  final String estado;
  final String? error;

  factory ResultadoOperacion.deJson(Map<String, dynamic> j) => ResultadoOperacion(
        id: j['id'] as String,
        estado: j['estado'] as String,
        error: j['error'] as String?,
      );
}

/// Lo que baja `GET /campo/servicios`.
class Descarga {
  const Descarga({
    required this.dias,
    required this.conceptosGasto,
    required this.hoy,
    required this.persona,
    this.hasta,
  });

  final List<DiaServicio> dias;
  final List<String> conceptosGasto;

  /// Fecha de hoy en Lima según el servidor, `AAAA-MM-DD`.
  final String hoy;
  final String persona;

  /// Última fecha que cubre la descarga, `AAAA-MM-DD`.
  final String? hasta;

  factory Descarga.deJson(Map<String, dynamic> j) => Descarga(
        dias: [
          for (final d in j['dias'] as List) DiaServicio(d as Map<String, dynamic>),
        ],
        conceptosGasto: [for (final c in (j['conceptosGasto'] ?? const []) as List) c as String],
        hoy: j['hoy'] as String,
        hasta: j['hasta'] as String?,
        persona: ((j['persona'] as Map<String, dynamic>?)?['nombre'] ?? '') as String,
      );
}

/// Un día ya trabajado, tal como se lista en el historial.
class FilaHistorial {
  const FilaHistorial({
    required this.id,
    required this.numero,
    required this.total,
    required this.fecha,
    required this.codigoActa,
    required this.actividad,
    required this.cliente,
    required this.numeroInstalacion,
    this.distrito,
    this.fotos = 0,
    this.informe,
  });

  factory FilaHistorial.deJson(Map<String, dynamic> j) => FilaHistorial(
        id: j['id'] as int,
        numero: j['numero'] as int,
        total: j['total'] as int,
        fecha: j['fecha'] as String,
        codigoActa: j['codigoActa'] as String,
        actividad: j['actividad'] as String,
        cliente: j['cliente'] as String,
        numeroInstalacion: j['numeroInstalacion'] as String,
        distrito: j['distrito'] as String?,
        fotos: (j['fotos'] ?? 0) as int,
        informe: j['informe'] as String?,
      );

  /// El mismo resumen, de un día que está en el teléfono.
  factory FilaHistorial.deDia(DiaServicio dia) => FilaHistorial(
        id: dia.id,
        numero: dia.numero,
        total: dia.total,
        fecha: dia.fecha,
        codigoActa: dia.codigoActa,
        actividad: dia.actividad,
        cliente: dia.cliente,
        numeroInstalacion: dia.numeroInstalacion,
        distrito: dia.distrito,
        fotos: dia.informe.expand((c) => c.tomas).where((t) => t.diaId == dia.id).length,
        informe: dia.envio?.estado,
      );

  final int id;
  final int numero;
  final int total;

  /// Fecha programada, `AAAA-MM-DD`.
  final String fecha;
  final String codigoActa;
  final String actividad;
  final String cliente;
  final String numeroInstalacion;
  final String? distrito;

  /// Fotos que se tomaron ese día.
  final int fotos;

  /// Estado del informe del día (`EnvioInforme.estado`). Vacío si no se envió desde la app.
  final String? informe;
}

/// Una página del historial que respondió el servidor.
class PaginaHistorial {
  const PaginaHistorial({required this.total, required this.pagina, required this.filas});

  factory PaginaHistorial.deJson(Map<String, dynamic> j) => PaginaHistorial(
        total: j['total'] as int,
        pagina: j['pagina'] as int,
        filas: [
          for (final d in j['dias'] as List) FilaHistorial.deJson(d as Map<String, dynamic>),
        ],
      );

  final int total;
  final int pagina;
  final List<FilaHistorial> filas;
}
