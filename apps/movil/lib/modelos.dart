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

  static String nombre(String tipo) => switch (tipo) {
        iniciar => 'Inicio del día',
        cerrarDia => 'Cierre del día',
        gasto => 'Gasto',
        _ => tipo,
      };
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

  /// Copia con cambios. Para borrar el bloqueo se pasa `sinBloqueo: true`.
  DiaServicio con({
    String? estado,
    DateTime? inicioReal,
    DateTime? finReal,
    String? realizado,
    List<GastoCampo>? gastos,
    bool sinBloqueo = false,
  }) {
    final copia = Map<String, dynamic>.from(_j);
    if (estado != null) copia['estado'] = estado;
    if (inicioReal != null) copia['inicioReal'] = inicioReal.toUtc().toIso8601String();
    if (finReal != null) copia['finReal'] = finReal.toUtc().toIso8601String();
    if (realizado != null) copia['realizado'] = realizado;
    if (gastos != null) copia['gastos'] = [for (final g in gastos) g.aJson()];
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
  });

  final List<DiaServicio> dias;
  final List<String> conceptosGasto;

  /// Fecha de hoy en Lima según el servidor, `AAAA-MM-DD`.
  final String hoy;
  final String persona;

  factory Descarga.deJson(Map<String, dynamic> j) => Descarga(
        dias: [
          for (final d in j['dias'] as List) DiaServicio(d as Map<String, dynamic>),
        ],
        conceptosGasto: [for (final c in (j['conceptosGasto'] ?? const []) as List) c as String],
        hoy: j['hoy'] as String,
        persona: ((j['persona'] as Map<String, dynamic>?)?['nombre'] ?? '') as String,
      );
}
