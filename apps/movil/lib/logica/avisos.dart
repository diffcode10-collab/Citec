import 'dart:convert';

import '../modelos.dart';

/// Aviso para el líder: algo cambió en su programación desde la última descarga.
class AvisoCampo {
  const AvisoCampo({
    required this.id,
    required this.tipo,
    required this.titulo,
    required this.texto,
    required this.cuando,
    this.diaId,
    this.leido = false,
  });

  factory AvisoCampo.deJson(Map<String, dynamic> j) => AvisoCampo(
        id: j['id'] as String,
        tipo: j['tipo'] as String,
        titulo: j['titulo'] as String,
        texto: j['texto'] as String,
        cuando: DateTime.parse(j['cuando'] as String).toLocal(),
        diaId: j['diaId'] as int?,
        leido: j['leido'] == true,
      );

  static const nuevo = 'NUEVO';
  static const cambio = 'CAMBIO';
  static const retirado = 'RETIRADO';
  static const autorizado = 'AUTORIZADO';
  static const rechazado = 'RECHAZADO';

  final String id;
  final String tipo;
  final String titulo;
  final String texto;
  final DateTime cuando;

  /// Día de servicio al que lleva el aviso (si sigue en la lista).
  final int? diaId;
  final bool leido;

  AvisoCampo comoLeido() => AvisoCampo(
        id: id,
        tipo: tipo,
        titulo: titulo,
        texto: texto,
        cuando: cuando,
        diaId: diaId,
        leido: true,
      );

  Map<String, dynamic> aJson() => {
        'id': id,
        'tipo': tipo,
        'titulo': titulo,
        'texto': texto,
        'cuando': cuando.toUtc().toIso8601String(),
        'diaId': ?diaId,
        'leido': leido,
      };
}

/// Cuántos avisos se guardan en el teléfono (los más recientes).
const maximoAvisos = 40;

List<AvisoCampo> avisosDeTexto(String? texto) {
  if (texto == null || texto.isEmpty) return const [];
  try {
    return [
      for (final j in jsonDecode(texto) as List<dynamic>)
        AvisoCampo.deJson(j as Map<String, dynamic>),
    ];
  } on Object {
    return const [];
  }
}

String avisosATexto(List<AvisoCampo> avisos) =>
    jsonEncode([for (final a in avisos.take(maximoAvisos)) a.aJson()]);

/// «24/12 08:00» o «24/12».
String _cuando(DiaServicio dia) {
  final partes = dia.fecha.split('-');
  final fecha = '${partes[2]}/${partes[1]}';
  return dia.horaInicio == null ? fecha : '$fecha ${dia.horaInicio}';
}

bool _porHacer(DiaServicio dia) => dia.estado == EstadoDia.programado;

/// Compara lo que había en el teléfono con lo que acaba de bajar y arma los avisos: servicios
/// nuevos, cambios de fecha u hora y servicios que salieron de la lista. De la programación solo
/// mira lo que está por hacer: nuevo o cambiado, de [hoy] en adelante; retirado, también lo atrasado,
/// que sigue en la lista hasta que la oficina lo resuelve. También avisa lo que la oficina decidió
/// sobre los adicionales y sobre el informe.
List<AvisoCampo> avisosDeCambios(
  List<DiaServicio> antes,
  List<DiaServicio> ahora, {
  required String hoy,
  required DateTime cuando,
}) {
  final previos = {for (final d in antes) d.id: d};
  final actuales = {for (final d in ahora) d.id: d};
  final avisos = <AvisoCampo>[];
  var n = 0;
  AvisoCampo aviso(String tipo, String titulo, String texto, [int? diaId]) => AvisoCampo(
        id: '${cuando.microsecondsSinceEpoch}-${n++}',
        tipo: tipo,
        titulo: titulo,
        texto: texto,
        cuando: cuando,
        diaId: diaId,
      );

  for (final dia in ahora.where((d) => _porHacer(d) && d.fecha.compareTo(hoy) >= 0)) {
    final previo = previos[dia.id];
    if (previo == null) {
      avisos.add(aviso(AvisoCampo.nuevo, 'Nuevo servicio', '${dia.cliente} · ${_cuando(dia)}', dia.id));
    } else if (previo.fecha != dia.fecha || previo.horaInicio != dia.horaInicio) {
      avisos.add(aviso(
        AvisoCampo.cambio,
        'Cambio de horario',
        '${dia.cliente}: antes ${_cuando(previo)}, ahora ${_cuando(dia)}',
        dia.id,
      ));
    }
  }
  for (final dia in antes.where(_porHacer)) {
    if (!actuales.containsKey(dia.id)) {
      avisos.add(aviso(
        AvisoCampo.retirado,
        'Servicio retirado de tu lista',
        '${dia.cliente} · ${_cuando(dia)}. La oficina lo reprogramó o lo asignó a otra cuadrilla.',
      ));
    }
  }

  // Los adicionales son del servicio y se repiten en cada uno de sus días: se avisa una vez.
  final pendientes = {
    for (final dia in antes)
      for (final a in dia.adicionales)
        if (a.estado == EstadoAdicional.pendiente) a.operacionId,
  };
  for (final dia in ahora) {
    for (final a in dia.adicionales) {
      if (a.estado == EstadoAdicional.pendiente || !pendientes.remove(a.operacionId)) continue;
      final autorizado = a.estado == EstadoAdicional.autorizado;
      avisos.add(aviso(
        autorizado ? AvisoCampo.autorizado : AvisoCampo.rechazado,
        autorizado ? 'Adicional autorizado' : 'Adicional no autorizado',
        [
          '${dia.cliente}: ${a.descripcion}',
          if (!autorizado && a.respuesta != null) a.respuesta!,
        ].join('. '),
        dia.id,
      ));
    }
  }

  for (final dia in ahora) {
    final envio = dia.envio;
    final previo = previos[dia.id];
    if (envio == null || previo == null || envio.estado == previo.envio?.estado) continue;
    if (envio.aprobado) {
      avisos.add(aviso(
        AvisoCampo.autorizado,
        'Informe aprobado',
        '${dia.cliente}: ${envio.resueltoPor ?? 'el analista'} dio el OK.'
            '${dia.estado == EstadoDia.ejecutado ? '' : ' Ya se puede cerrar ${dia.nombreCorto}.'}',
        dia.id,
      ));
    } else if (envio.devuelto) {
      avisos.add(aviso(
        AvisoCampo.rechazado,
        'Informe devuelto',
        [dia.cliente, ?envio.nota].join(': '),
        dia.id,
      ));
    }
  }
  return avisos;
}
