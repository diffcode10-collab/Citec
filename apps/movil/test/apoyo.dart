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
