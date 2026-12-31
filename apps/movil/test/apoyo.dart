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
  List<Map<String, dynamic>> puntos = const [],
  List<Map<String, dynamic>> adicionales = const [],
  bool soyLider = true,
  Map<String, dynamic>? informe,
  List<String> analistas = const [],
  String? finReal,
}) =>
    DiaServicio({
      'id': id,
      'numero': numero,
      'total': total,
      'fecha': fecha,
      'horaInicio': horaInicio,
      'horaFin': '13:00',
      'estado': estado,
      'soyLider': soyLider,
      'informe': informe,
      'analistas': analistas,
      'inicioReal': null,
      'finReal': finReal,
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
      'puntos': puntos,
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

/// Envío del informe como lo devuelve el servidor.
Map<String, dynamic> envioDePrueba(String estado, {String? nota, String? okInternoDe}) => {
      'estado': estado,
      'enviadoPor': 'Marco Demo',
      'enviadoEn': '2026-12-23T14:30:00.000Z',
      'okInternoDe': okInternoDe,
      'resueltoPor': estado == 'ENVIADO' ? null : 'Ana Demo',
      'resueltoEn': estado == 'ENVIADO' ? null : '2026-12-23T15:00:00.000Z',
      'nota': nota,
    };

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

/// Foto que ya está en el servidor. Sin [id], la agregó la oficina.
Map<String, dynamic> tomaDePrueba(
  String? id, {
  int adjuntoId = 1,
  String? momento,
  String? texto,
  int diaId = 1,
  bool aprobado = false,
}) =>
    {
      'adjuntoId': adjuntoId,
      'operacionId': id,
      'momento': momento,
      'descripcion': texto,
      'tomadaEn': '2026-12-23T14:30:00.000Z',
      'por': id == null ? null : 'Marco Demo',
      'diaId': id == null ? null : diaId,
      'aprobado': aprobado,
    };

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
      'tomas': <Map<String, dynamic>>[],
      'verificado': false,
    };

FotoLocal fotoDePrueba(
  String id,
  int item, {
  String? momento,
  int servicioId = 10,
  int diaId = 1,
  String ruta = 'no-existe.jpg',
  String? punto,
  String? descripcion,
  String? reemplazaA,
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
      destino: punto == null ? FotoLocal.casillero : FotoLocal.punto,
      referencia: punto,
      descripcion: descripcion,
      reemplazaA: reemplazaA,
    );
