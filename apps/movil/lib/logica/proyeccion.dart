import 'dart:math' as math;

import '../modelos.dart';

/// Lo que la pantalla muestra = lo último que bajó del servidor + lo que el líder hizo y aún no se
/// envía. Estas funciones son puras: no tocan la base ni la red, así se prueban solas.

/// Devuelve el día tal como queda después de la operación.
DiaServicio aplicarOperacion(DiaServicio dia, Operacion op) {
  switch (op.tipo) {
    case TipoOperacion.video:
      return _aplicarVideo(dia, op);
    case TipoOperacion.trabajo:
      return _aplicarTrabajo(dia, op);
    case TipoOperacion.adicional:
      return _aplicarAdicional(dia, op);
    case TipoOperacion.incidente:
      return _aplicarIncidente(dia, op);
  }
  if (op.diaId != dia.id) return dia;
  switch (op.tipo) {
    case TipoOperacion.iniciar:
      if (dia.estado != EstadoDia.programado) return dia;
      return dia.con(estado: EstadoDia.enCurso, inicioReal: op.ocurridoEn, sinBloqueo: true);
    case TipoOperacion.cerrarDia:
      if (dia.estado != EstadoDia.enCurso) return dia;
      return dia.con(
        estado: EstadoDia.ejecutado,
        finReal: op.ocurridoEn,
        realizado: op.datos['realizado'] as String?,
      );
    case TipoOperacion.noEjecutado || TipoOperacion.reprogramar:
      if (dia.estado != EstadoDia.enCurso) return dia;
      return dia.con(
        sinEjecutar: SinEjecutar(resultado: op.tipo, motivo: (op.datos['motivo'] ?? '') as String),
      );
    case TipoOperacion.gasto:
      if (dia.gastos.any((g) => g.operacionId == op.id)) return dia;
      final concepto = (op.datos['concepto'] ?? '') as String;
      final detalle = op.datos['detalle'] as String?;
      return dia.con(
        gastos: [
          ...dia.gastos,
          GastoCampo(
            operacionId: op.id,
            descripcion: detalle == null || detalle.isEmpty ? concepto : '$concepto: $detalle',
            monto: (op.datos['monto'] ?? '0.00') as String,
            moneda: (op.datos['moneda'] ?? 'PEN') as String,
          ),
        ],
      );
    default:
      return dia;
  }
}

/// La lista de fotos es del servicio, no del día: el video marcado vale para todos sus días.
DiaServicio _aplicarVideo(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  final item = op.datos['plantillaItemId'];
  final tanque = op.datos['tanqueId'];
  final casilleros = dia.casilleros;
  final i = casilleros.indexWhere((c) => c.plantillaItemId == item && c.tanqueId == tanque);
  if (i < 0) return dia;
  casilleros[i] = casilleros[i].con(verificado: op.datos['verificado'] != false);
  return dia.con(casilleros: casilleros);
}

/// Las partidas cotizadas son del servicio: la marca vale para todos sus días.
DiaServicio _aplicarTrabajo(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  final trabajos = dia.trabajos;
  final i = trabajos.indexWhere((t) => t.lineaId == op.datos['lineaId']);
  if (i < 0) return dia;
  trabajos[i] = trabajos[i].con(realizado: op.datos['realizado'] != false);
  return dia.con(trabajos: trabajos);
}

DiaServicio _aplicarAdicional(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  if (dia.adicionales.any((a) => a.operacionId == op.id)) return dia;
  return dia.con(
    adicionales: [
      ...dia.adicionales,
      AdicionalCampo(
        operacionId: op.id,
        descripcion: (op.datos['descripcion'] ?? '') as String,
        cantidad: (op.datos['cantidad'] ?? '1') as String,
      ),
    ],
  );
}

DiaServicio _aplicarIncidente(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  if (dia.incidentes.any((i) => i.operacionId == op.id)) return dia;
  return dia.con(
    incidentes: [
      ...dia.incidentes,
      IncidenteCampo(
        operacionId: op.id,
        descripcion: (op.datos['descripcion'] ?? '') as String,
        ocurridoEn: op.ocurridoEn,
      ),
    ],
  );
}

/// Suma una foto tomada con la app a su casillero. Vale para todos los días del servicio.
DiaServicio aplicarFoto(DiaServicio dia, FotoLocal foto) {
  if (foto.servicioId != dia.servicioId || !foto.esDeLista) return dia;
  final casilleros = dia.casilleros;
  final i = casilleros.indexWhere(foto.esDe);
  if (i < 0) return dia;
  final c = casilleros[i];
  casilleros[i] = c.con(
    fotos: c.fotos + 1,
    antes: c.antes + (foto.momento == Momento.antes ? 1 : 0),
    despues: c.despues + (foto.momento == Momento.despues ? 1 : 0),
  );
  return dia.con(casilleros: casilleros);
}

/// Aplica en orden las operaciones y las fotos pendientes sobre los días del servidor.
///
/// Además levanta el bloqueo «primero cierra el día anterior» cuando ese día ya quedó cerrado en el
/// teléfono: el servidor lo confirma al sincronizar.
List<DiaServicio> proyectar(
  List<DiaServicio> dias,
  List<Operacion> operaciones, [
  List<FotoLocal> fotos = const [],
]) {
  final porId = {for (final d in dias) d.id: d};
  for (final op in operaciones.where((o) => o.pendiente)) {
    if (TipoOperacion.delServicio.contains(op.tipo)) {
      porId.updateAll((_, dia) => aplicarOperacion(dia, op));
      continue;
    }
    final dia = porId[op.diaId];
    if (dia != null) porId[op.diaId] = aplicarOperacion(dia, op);
  }
  for (final foto in fotos.where((f) => f.pendiente)) {
    porId.updateAll((_, dia) => aplicarFoto(dia, foto));
  }
  return [
    for (final original in dias)
      _sinBloqueoResuelto(porId[original.id]!, porId.values),
  ];
}

DiaServicio _sinBloqueoResuelto(DiaServicio dia, Iterable<DiaServicio> todos) {
  if (dia.bloqueoCodigo != 'DIA_ANTERIOR') return dia;
  final anterior = todos
      .where((d) => d.servicioId == dia.servicioId && d.numero == dia.numero - 1)
      .firstOrNull;
  return anterior != null && anterior.estado == EstadoDia.ejecutado
      ? dia.con(sinBloqueo: true)
      : dia;
}

/// Por qué el líder no puede iniciar el día (`null` si puede).
String? motivoNoIniciar(DiaServicio dia, List<DiaServicio> todos) {
  if (dia.estado != EstadoDia.programado) return 'El día ya fue iniciado.';
  if (dia.bloqueo != null) return dia.bloqueo;
  final enCurso = todos
      .where((d) =>
          d.servicioId == dia.servicioId && d.id != dia.id && d.estado == EstadoDia.enCurso)
      .firstOrNull;
  if (enCurso != null) return 'Primero cierra el día ${enCurso.numero} de este servicio.';
  return null;
}

/// Los días agrupados para la pantalla principal.
class Agenda {
  const Agenda({required this.hoy, required this.proximos, required this.anteriores});

  final List<DiaServicio> hoy;
  final List<DiaServicio> proximos;
  final List<DiaServicio> anteriores;

  bool get vacia => hoy.isEmpty && proximos.isEmpty && anteriores.isEmpty;
}

/// Separa los días en hoy, próximos y anteriores. Lo que sigue en curso de un día anterior se
/// muestra en «hoy»: es lo que el líder tiene que cerrar.
Agenda armarAgenda(List<DiaServicio> dias, String hoy) {
  final deHoy = <DiaServicio>[];
  final proximos = <DiaServicio>[];
  final anteriores = <DiaServicio>[];
  for (final dia in dias) {
    final orden = dia.fecha.compareTo(hoy);
    if (orden == 0 || (orden < 0 && dia.estado == EstadoDia.enCurso)) {
      deHoy.add(dia);
    } else if (orden > 0) {
      proximos.add(dia);
    } else {
      anteriores.add(dia);
    }
  }
  int porHorario(DiaServicio a, DiaServicio b) {
    final fecha = a.fecha.compareTo(b.fecha);
    return fecha != 0 ? fecha : (a.horaInicio ?? '').compareTo(b.horaInicio ?? '');
  }

  deHoy.sort(porHorario);
  proximos.sort(porHorario);
  anteriores.sort((a, b) => porHorario(b, a));
  return Agenda(hoy: deHoy, proximos: proximos, anteriores: anteriores);
}

/// Valida un monto escrito por el líder y lo devuelve con dos decimales («45.50»), o `null`.
String? normalizarMonto(String texto) {
  // «15.» (el punto quedó suelto al escribir) vale como 15.
  final limpio = texto.trim().replaceAll(',', '.').replaceFirst(RegExp(r'\.$'), '');
  if (!RegExp(r'^\d{1,7}(\.\d{1,2})?$').hasMatch(limpio)) return null;
  final partes = limpio.split('.');
  final entero = int.parse(partes[0]);
  final decimales = (partes.length > 1 ? partes[1] : '').padRight(2, '0');
  if (entero == 0 && int.parse(decimales) == 0) return null;
  return '$entero.$decimales';
}

/// Valida una cantidad escrita por el líder y la devuelve sin ceros de más («3», «2.5»), o `null`.
String? normalizarCantidad(String texto) =>
    normalizarMonto(texto)?.replaceFirst(RegExp(r'\.?0+$'), '');

/// «2 de 4 partidas · 1 adicional».
String resumenTrabajos(DiaServicio dia) {
  final trabajos = dia.trabajos;
  final adicionales = dia.adicionales.length;
  return [
    trabajos.isEmpty
        ? 'Sin partidas cotizadas'
        : '${trabajos.where((t) => t.realizado).length} de ${trabajos.length} partidas',
    if (adicionales > 0) adicionales == 1 ? '1 adicional' : '$adicionales adicionales',
  ].join(' · ');
}

/// «Ninguno reportado», «1 reportado», «2 reportados».
String resumenIncidentes(DiaServicio dia) => switch (dia.incidentes.length) {
      0 => 'Ninguno reportado',
      1 => '1 reportado',
      final n => '$n reportados',
    };

/// Total de los gastos por moneda, sin decimales binarios: suma en céntimos enteros.
/// Devuelve, por ejemplo, `S/ 43.50` o `S/ 43.50 + US\$ 10.00`; `null` si no hay gastos.
String? totalGastos(List<GastoCampo> gastos) {
  final centimos = <String, int>{};
  for (final gasto in gastos) {
    final partes = gasto.monto.split('.');
    final entero = int.tryParse(partes[0]) ?? 0;
    final decimal = partes.length > 1 ? int.tryParse(partes[1].padRight(2, '0').substring(0, 2)) ?? 0 : 0;
    centimos.update(gasto.moneda, (v) => v + entero * 100 + decimal, ifAbsent: () => entero * 100 + decimal);
  }
  if (centimos.isEmpty) return null;
  String texto(String moneda, int total) =>
      '${moneda == 'USD' ? 'US\$' : 'S/'} ${total ~/ 100}.${(total % 100).toString().padLeft(2, '0')}';
  return [
    if (centimos.containsKey('PEN')) texto('PEN', centimos['PEN']!),
    if (centimos.containsKey('USD')) texto('USD', centimos['USD']!),
  ].join(' + ');
}

/// Cuántas fotos obligatorias le faltan al servicio.
int fotosObligatoriasPendientes(DiaServicio dia) =>
    dia.casilleros.where((c) => c.obligatorio && !c.completo).length;

/// Resumen de la lista de fotos: «8 de 13 · faltan 5 obligatorias». `null` si no hay lista.
String? resumenFotos(DiaServicio dia) {
  final casilleros = dia.casilleros;
  if (casilleros.isEmpty) return null;
  final listos = casilleros.where((c) => c.completo).length;
  final faltan = fotosObligatoriasPendientes(dia);
  final avance = '$listos de ${casilleros.length}';
  if (faltan == 0) return listos == casilleros.length ? '$avance · completas' : '$avance · obligatorias completas';
  return '$avance · ${faltan == 1 ? 'falta 1 obligatoria' : 'faltan $faltan obligatorias'}';
}

/// Por qué el líder todavía no puede culminar (`null` si puede). Las fotos se exigen al culminar
/// el servicio, es decir, en su último día: las de «después» no existen antes.
String? motivoNoCulminar(DiaServicio dia) =>
    dia.esUltimoDia && fotosObligatoriasPendientes(dia) > 0
        ? 'Completa las fotos obligatorias para culminar.'
        : null;

/// El siguiente casillero que falta, empezando después de [desde]: primero los obligatorios.
/// Los videos no cuentan: no se fotografían.
Casillero? siguienteFoto(DiaServicio dia, {String? desde}) {
  final casilleros = dia.casilleros;
  final inicio = desde == null ? 0 : casilleros.indexWhere((c) => c.clave == desde) + 1;
  final enOrden = [...casilleros.skip(inicio), ...casilleros.take(inicio)];
  final faltan = enOrden.where((c) => !c.esVideo && !c.completo);
  return faltan.where((c) => c.obligatorio).firstOrNull ?? faltan.firstOrNull;
}

/// Distancia en metros entre dos puntos (fórmula del semiverseno).
double distanciaMetros(double lat1, double lon1, double lat2, double lon2) {
  const radio = 6371000.0;
  double rad(double grados) => grados * math.pi / 180;
  final dLat = rad(lat2 - lat1);
  final dLon = rad(lon2 - lon1);
  final a = math.pow(math.sin(dLat / 2), 2) +
      math.cos(rad(lat1)) * math.cos(rad(lat2)) * math.pow(math.sin(dLon / 2), 2);
  return 2 * radio * math.asin(math.sqrt(a));
}

/// «A 18 m» o «A 2.4 km».
String textoDistancia(double metros) =>
    metros < 1000 ? 'A ${metros.round()} m' : 'A ${(metros / 1000).toStringAsFixed(1)} km';

/// Tamaño legible: «9.4 MB» o «640 KB».
String textoPeso(int bytes) => bytes >= 1024 * 1024
    ? '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB'
    : '${(bytes / 1024).ceil()} KB';
