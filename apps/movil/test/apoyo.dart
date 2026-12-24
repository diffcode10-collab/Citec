import 'package:citec_campo/modelos.dart';

/// Día de servicio ficticio para las pruebas.
DiaServicio diaDePrueba({
  int id = 1,
  int servicioId = 10,
  int numero = 1,
  int total = 1,
  String fecha = '2026-12-23',
  String estado = EstadoDia.programado,
  String? horaInicio = '08:00',
  String? bloqueo,
  String? bloqueoCodigo,
  List<Map<String, dynamic>> fotos = const [],
  List<Map<String, dynamic>> trabajos = const [],
  List<Map<String, dynamic>> adicionales = const [],
}) =>
    DiaServicio({
      'id': id,
      'numero': numero,
      'total': total,
      'fecha': fecha,
      'horaInicio': horaInicio,
      'horaFin': '13:00',
      'estado': estado,
      'inicioReal': null,
      'finReal': null,
      'realizado': null,
      'bloqueo': bloqueo,
      'bloqueoCodigo': bloqueoCodigo,
      'cuadrilla': 'Cuadrilla demo',
      'vehiculo': null,
      'personal': [
        {'id': 1, 'nombre': 'Lucía Demo', 'telefono': null, 'esLider': true},
      ],
      'gastos': <Map<String, dynamic>>[],
      'fotos': fotos,
      'trabajos': trabajos,
      'adicionales': adicionales,
      'servicio': {
        'id': servicioId,
        'codigoActa': 'ACTA-DEMO-$servicioId',
        'actividad': 'Mantenimiento demo',
        'indicaciones': null,
        'observaciones': null,
        'condicionHoraria': null,
        'fechaLimite': null,
      },
      'instalacion': {
        'numero': '900000$servicioId',
        'razonSocial': 'Cliente ficticio $servicioId',
        'direccion': 'Av. Ficticia 123',
        'distrito': 'Lima',
        'provincia': 'Lima',
        'latitud': -12.05,
        'longitud': -77.04,
        'enlaceMapa': null,
        'contactoNombre': 'Contacto de prueba',
        'contactoTelefono': '900000100',
        'observaciones': null,
        'tanques': [
          {'serie': 'TQ-1', 'capacidadGal': '1000', 'fabricante': null, 'delServicio': true},
        ],
      },
    });

Operacion operacionDePrueba(
  String id,
  String tipo, {
  int diaId = 1,
  int servicioId = 10,
  Map<String, dynamic> datos = const {},
  DateTime? ocurridoEn,
}) =>
    Operacion(
      id: id,
      tipo: tipo,
      servicioId: servicioId,
      diaId: diaId,
      ocurridoEn: ocurridoEn ?? DateTime.utc(2026, 12, 23, 14),
      datos: datos,
    );

/// Dos partidas cotizadas ficticias.
List<Map<String, dynamic>> trabajosDePrueba() => [
      {
        'lineaId': 71,
        'descripcion': 'Cambio de válvula',
        'cantidad': '2',
        'unidad': 'UND',
        'realizado': false,
      },
      {
        'lineaId': 72,
        'descripcion': 'Pintado del tanque',
        'cantidad': '1.5',
        'unidad': 'M2',
        'realizado': false,
      },
    ];

/// Lista de fotos ficticia: una foto obligatoria, un antes y después, un video y una opcional.
List<Map<String, dynamic>> casillerosDePrueba() => [
      _casillero(1, 'Fachada de la instalación', 'FOTO'),
      _casillero(2, 'Válvula de llenado', 'ANTES_DESPUES', minimas: 2),
      _casillero(3, 'Video de pruebas', 'VIDEO', minimas: 0),
      _casillero(4, 'Otros hallazgos', 'FOTO', obligatorio: false),
    ];

Map<String, dynamic> _casillero(
  int item,
  String descripcion,
  String modo, {
  int minimas = 1,
  bool obligatorio = true,
}) =>
    {
      'clave': '$item:0',
      'plantillaItemId': item,
      'tanqueId': null,
      'descripcion': descripcion,
      'modo': modo,
      'fotosMinimas': minimas,
      'obligatorio': obligatorio,
      'fotos': 0,
      'antes': 0,
      'despues': 0,
      'verificado': false,
    };

FotoLocal fotoDePrueba(
  String id,
  int item, {
  String? momento,
  int servicioId = 10,
  int diaId = 1,
  String ruta = 'no-existe.jpg',
}) =>
    FotoLocal(
      id: id,
      servicioId: servicioId,
      diaId: diaId,
      plantillaItemId: item,
      tanqueId: null,
      momento: momento,
      ruta: ruta,
      tomadaEn: DateTime.utc(2026, 12, 23, 14, 30),
      bytes: 1024,
    );
