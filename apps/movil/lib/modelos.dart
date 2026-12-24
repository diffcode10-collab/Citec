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
  static const trabajo = 'TRABAJO';
  static const adicional = 'ADICIONAL';
  static const incidente = 'INCIDENTE';
  static const noEjecutado = 'NO_EJECUTADO';
  static const reprogramar = 'REPROGRAMAR';

  /// Lo que vale para todos los días del servicio, no solo para el día en que se registró.
  static const delServicio = {video, trabajo, adicional, incidente};

  static String nombre(String tipo) => switch (tipo) {
        trabajo => 'Trabajo marcado',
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

/// Incidente que el líder reportó en el servicio.
class IncidenteCampo {
  const IncidenteCampo({
    required this.operacionId,
    required this.descripcion,
    required this.ocurridoEn,
  });

  final String operacionId;
  final String descripcion;
  final DateTime ocurridoEn;

  factory IncidenteCampo.deJson(Map<String, dynamic> j) => IncidenteCampo(
        operacionId: j['operacionId'] as String,
        descripcion: j['descripcion'] as String,
        ocurridoEn: DateTime.parse(j['ocurridoEn'] as String).toLocal(),
      );

  Map<String, dynamic> aJson() => {
        'operacionId': operacionId,
        'descripcion': descripcion,
        'ocurridoEn': ocurridoEn.toUtc().toIso8601String(),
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

/// Partida cotizada del servicio, sin montos. El líder marca si se hizo.
class TrabajoCotizado {
  const TrabajoCotizado({
    required this.lineaId,
    required this.descripcion,
    required this.cantidad,
    required this.realizado,
    this.unidad,
  });

  final int lineaId;
  final String descripcion;
  final String cantidad;
  final String? unidad;
  final bool realizado;

  factory TrabajoCotizado.deJson(Map<String, dynamic> j) => TrabajoCotizado(
        lineaId: j['lineaId'] as int,
        descripcion: j['descripcion'] as String,
        cantidad: j['cantidad'] as String,
        unidad: j['unidad'] as String?,
        realizado: j['realizado'] == true,
      );

  Map<String, dynamic> aJson() => {
        'lineaId': lineaId,
        'descripcion': descripcion,
        'cantidad': cantidad,
        'unidad': unidad,
        'realizado': realizado,
      };

  TrabajoCotizado con({required bool realizado}) => TrabajoCotizado(
        lineaId: lineaId,
        descripcion: descripcion,
        cantidad: cantidad,
        unidad: unidad,
        realizado: realizado,
      );
}

/// Lo que la oficina decidió sobre un adicional informado desde la app.
abstract final class EstadoAdicional {
  static const pendiente = 'PENDIENTE';
  static const autorizado = 'AUTORIZADO';
  static const rechazado = 'RECHAZADO';
}

/// Trabajo fuera de lo cotizado que el líder informó. La oficina lo autoriza o lo rechaza.
class AdicionalCampo {
  const AdicionalCampo({
    required this.operacionId,
    required this.descripcion,
    required this.cantidad,
    this.estado = EstadoAdicional.pendiente,
    this.respuesta,
  });

  final String operacionId;
  final String descripcion;
  final String cantidad;
  final String estado;

  /// Motivo de la oficina si no procedió.
  final String? respuesta;

  factory AdicionalCampo.deJson(Map<String, dynamic> j) => AdicionalCampo(
        operacionId: j['operacionId'] as String,
        descripcion: j['descripcion'] as String,
        cantidad: j['cantidad'] as String,
        estado: j['estado'] as String,
        respuesta: j['respuesta'] as String?,
      );

  Map<String, dynamic> aJson() => {
        'operacionId': operacionId,
        'descripcion': descripcion,
        'cantidad': cantidad,
        'estado': estado,
        'respuesta': respuesta,
      };
}

/// Cómo se llena un casillero de la lista de fotos.
abstract final class ModoCasillero {
  static const foto = 'FOTO';
  static const antesDespues = 'ANTES_DESPUES';
  static const video = 'VIDEO';
}

/// Momento de una foto en un casillero de «antes y después».
abstract final class Momento {
  static const antes = 'ANTES';
  static const despues = 'DESPUES';
}

/// Un casillero de la lista de fotos del servicio: lo que la plantilla de informe de la actividad
/// pide fotografiar, con lo que ya se tomó (enviado o por enviar).
class Casillero {
  const Casillero({
    required this.clave,
    required this.plantillaItemId,
    required this.tanqueId,
    required this.descripcion,
    required this.modo,
    required this.fotosMinimas,
    required this.obligatorio,
    this.fotos = 0,
    this.antes = 0,
    this.despues = 0,
    this.verificado = false,
  });

  final String clave;
  final int plantillaItemId;
  final int? tanqueId;
  final String descripcion;
  final String modo;
  final int fotosMinimas;
  final bool obligatorio;

  /// Fotos del casillero (todas), y cuántas son de «antes» y de «después».
  final int fotos;
  final int antes;
  final int despues;

  /// Solo para video: el líder marcó que lo grabó.
  final bool verificado;

  bool get esVideo => modo == ModoCasillero.video;
  bool get esAntesDespues => modo == ModoCasillero.antesDespues;

  /// Fotos subidas desde la oficina, sin indicar si son de antes o de después.
  int get _sinMomento => fotos - antes - despues;

  bool get tieneAntes => antes > 0 || _sinMomento > 0;
  bool get tieneDespues => despues > 0 || _sinMomento > (antes > 0 ? 0 : 1);

  bool get completo => switch (modo) {
        ModoCasillero.video => verificado,
        ModoCasillero.antesDespues => tieneAntes && tieneDespues,
        _ => fotos >= (fotosMinimas < 1 ? 1 : fotosMinimas),
      };

  /// El momento que toca fotografiar ahora (`null` si el casillero no es de antes y después).
  String? get momentoQueFalta =>
      !esAntesDespues ? null : (tieneAntes ? Momento.despues : Momento.antes);

  factory Casillero.deJson(Map<String, dynamic> j) => Casillero(
        clave: j['clave'] as String,
        plantillaItemId: j['plantillaItemId'] as int,
        tanqueId: j['tanqueId'] as int?,
        descripcion: j['descripcion'] as String,
        modo: j['modo'] as String,
        fotosMinimas: (j['fotosMinimas'] ?? 1) as int,
        obligatorio: j['obligatorio'] != false,
        fotos: (j['fotos'] ?? 0) as int,
        antes: (j['antes'] ?? 0) as int,
        despues: (j['despues'] ?? 0) as int,
        verificado: j['verificado'] == true,
      );

  Map<String, dynamic> aJson() => {
        'clave': clave,
        'plantillaItemId': plantillaItemId,
        'tanqueId': tanqueId,
        'descripcion': descripcion,
        'modo': modo,
        'fotosMinimas': fotosMinimas,
        'obligatorio': obligatorio,
        'fotos': fotos,
        'antes': antes,
        'despues': despues,
        'verificado': verificado,
      };

  Casillero con({int? fotos, int? antes, int? despues, bool? verificado}) => Casillero(
        clave: clave,
        plantillaItemId: plantillaItemId,
        tanqueId: tanqueId,
        descripcion: descripcion,
        modo: modo,
        fotosMinimas: fotosMinimas,
        obligatorio: obligatorio,
        fotos: fotos ?? this.fotos,
        antes: antes ?? this.antes,
        despues: despues ?? this.despues,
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
  });

  /// Destinos de una foto: un casillero de la lista del servicio, el comprobante de un gasto o el
  /// sustento de un reporte (adicional).
  static const casillero = 'CASILLERO';
  static const gasto = 'GASTO';
  static const reporte = 'REPORTE';

  /// A qué pertenece la foto.
  final String destino;

  /// Para un comprobante o un reporte: el id de la operación que lo registró.
  final String? referencia;

  bool get esComprobante => destino == gasto;

  /// Es de la lista de fotos del servicio (no acompaña a un gasto ni a un reporte).
  bool get esDeLista => destino == casillero;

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

  bool esDe(Casillero casillero) =>
      esDeLista &&
      plantillaItemId == casillero.plantillaItemId &&
      tanqueId == casillero.tanqueId;

  /// Campos del formulario que espera `POST /campo/fotos` (el archivo va aparte).
  Map<String, String> aEnvio() => {
        'id': id,
        'servicioId': '$servicioId',
        'diaId': '$diaId',
        if (!esDeLista) ...{'destino': destino, 'referencia': ?referencia},
        if (esDeLista) 'plantillaItemId': '$plantillaItemId',
        if (tanqueId != null) 'tanqueId': '$tanqueId',
        'momento': ?momento,
        'ocurridoEn': tomadaEn.toUtc().toIso8601String(),
        if (latitud != null) 'latitud': '$latitud',
        if (longitud != null) 'longitud': '$longitud',
      };

  FotoLocal con({String? estado, String? error}) => FotoLocal(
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
        estado: estado ?? this.estado,
        error: error ?? this.error,
        destino: destino,
        referencia: referencia,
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

/// Un día de servicio donde la persona es líder, con todo lo necesario para trabajar sin señal.
///
/// Guarda el JSON del servidor tal cual y expone lo que la app usa. Es inmutable: las acciones del
/// líder producen una copia con [con].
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

  /// Lista de fotos que pide la plantilla de informe de la actividad (vacía si no tiene).
  List<Casillero> get casilleros => _lista(_j['fotos'], Casillero.deJson);

  /// Partidas cotizadas del servicio y adicionales informados: valen para todos sus días.
  List<TrabajoCotizado> get trabajos => _lista(_j['trabajos'], TrabajoCotizado.deJson);
  List<AdicionalCampo> get adicionales => _lista(_j['adicionales'], AdicionalCampo.deJson);

  List<IncidenteCampo> get incidentes => _lista(_j['incidentes'], IncidenteCampo.deJson);

  /// El líder informó que este día no se ejecutó o que hay que reprogramarlo, y la oficina aún no
  /// lo resuelve.
  SinEjecutar? get sinEjecutar {
    final valor = _j['sinEjecutar'];
    return valor is Map<String, dynamic> ? SinEjecutar.deJson(valor) : null;
  }

  bool get esUltimoDia => numero >= total;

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
    List<TrabajoCotizado>? trabajos,
    List<AdicionalCampo>? adicionales,
    List<IncidenteCampo>? incidentes,
    SinEjecutar? sinEjecutar,
    bool sinBloqueo = false,
  }) {
    final copia = Map<String, dynamic>.from(_j);
    if (estado != null) copia['estado'] = estado;
    if (inicioReal != null) copia['inicioReal'] = inicioReal.toUtc().toIso8601String();
    if (finReal != null) copia['finReal'] = finReal.toUtc().toIso8601String();
    if (realizado != null) copia['realizado'] = realizado;
    if (gastos != null) copia['gastos'] = [for (final g in gastos) g.aJson()];
    if (casilleros != null) copia['fotos'] = [for (final c in casilleros) c.aJson()];
    if (trabajos != null) copia['trabajos'] = [for (final t in trabajos) t.aJson()];
    if (adicionales != null) copia['adicionales'] = [for (final a in adicionales) a.aJson()];
    if (incidentes != null) copia['incidentes'] = [for (final i in incidentes) i.aJson()];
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

/// Acción del líder que espera enviarse al servidor (o que el servidor rechazó).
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
