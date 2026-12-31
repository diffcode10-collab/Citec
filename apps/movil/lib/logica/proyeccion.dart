import 'dart:math' as math;

import '../modelos.dart';

/// Lo que la pantalla muestra = lo último que bajó del servidor + lo que el técnico hizo y aún no se
/// envía. Estas funciones son puras: no tocan la base ni la red, así se prueban solas.

/// Devuelve el día tal como queda después de la operación.
DiaServicio aplicarOperacion(DiaServicio dia, Operacion op) {
  switch (op.tipo) {
    case TipoOperacion.video:
      return _aplicarVideo(dia, op);
    case TipoOperacion.punto:
      return _aplicarPunto(dia, op);
    case TipoOperacion.describir:
      return _aplicarDescripcion(dia, op);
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
    case TipoOperacion.enviarInforme:
      final envio = dia.envio;
      if (envio != null && !envio.devuelto) return dia;
      return dia.con(envio: EnvioInforme.nuevo(op.ocurridoEn));
    case TipoOperacion.okInterno:
      final envio = dia.envio;
      if (envio == null || !envio.esperaOk) return dia;
      return dia.con(envio: envio.conOkInterno((op.datos['analista'] ?? '') as String));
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

/// El trabajo agregado también es del servicio: se ve en todos sus días.
DiaServicio _aplicarPunto(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  final puntos = dia.puntos;
  if (puntos.any((p) => p.puntoId == op.id)) return dia;
  return dia.con(puntos: [
    ...puntos,
    Casillero.agregado(puntoId: op.id, descripcion: (op.datos['descripcion'] ?? '') as String),
  ]);
}

/// Cambia lo escrito en una foto o en un trabajo agregado.
DiaServicio _aplicarDescripcion(DiaServicio dia, Operacion op) {
  if (op.servicioId != dia.servicioId) return dia;
  final texto = op.datos['descripcion'] as String?;
  final trabajo = op.datos['trabajo'];
  final foto = op.datos['foto'];
  if (trabajo != null) {
    return dia.con(puntos: [
      for (final p in dia.puntos) p.puntoId == trabajo ? p.con(descripcion: texto) : p,
    ]);
  }
  Casillero corregido(Casillero c) => c.con(tomas: [
        for (final t in c.tomas) t.id != null && t.id == foto ? t.describir(texto) : t,
      ]);
  return dia.con(
    casilleros: [for (final c in dia.casilleros) corregido(c)],
    puntos: [for (final p in dia.puntos) corregido(p)],
  );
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

/// Suma una foto tomada con la app a su punto del informe, o la pone en el lugar de la que
/// reemplaza. Vale para todos los días del servicio.
DiaServicio aplicarFoto(DiaServicio dia, FotoLocal foto) {
  if (foto.servicioId != dia.servicioId || !foto.esDelInforme) return dia;
  List<Casillero>? conFoto(List<Casillero> lista) {
    final i = lista.indexWhere(foto.esDe);
    if (i < 0 || lista[i].tomas.any((t) => t.id == foto.id)) return null;
    final tomas = [...lista[i].tomas];
    final anterior =
        foto.reemplazaA == null ? -1 : tomas.indexWhere((t) => t.id == foto.reemplazaA);
    if (anterior < 0) {
      tomas.add(foto.toma);
    } else {
      tomas[anterior] = foto.toma;
    }
    lista[i] = lista[i].con(tomas: tomas);
    return lista;
  }

  if (foto.destino == FotoLocal.punto) {
    final puntos = conFoto(dia.puntos);
    return puntos == null ? dia : dia.con(puntos: puntos);
  }
  final casilleros = conFoto(dia.casilleros);
  return casilleros == null ? dia : dia.con(casilleros: casilleros);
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

/// Si ya se puede llenar el informe del día. El líder primero lo inicia; a un compañero no lo
/// detiene un inicio que quizá sigue en el teléfono del líder, sin señal: le basta la fecha.
bool sePuedeInformar(DiaServicio dia, String hoy) =>
    !dia.soloConsulta &&
    (dia.estado != EstadoDia.programado || (!dia.soyLider && dia.fecha.compareTo(hoy) <= 0));

/// Su fecha ya pasó y no se inició: sigue en «Hoy» hasta que se haga o la oficina lo reprograme.
bool estaAtrasado(DiaServicio dia, String hoy) =>
    dia.estado == EstadoDia.programado && dia.fecha.compareTo(hoy) < 0;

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
  const Agenda({required this.hoy, required this.proximos, required this.hechos});

  final List<DiaServicio> hoy;
  final List<DiaServicio> proximos;

  /// Lo que ya se cerró, del más reciente al más antiguo. Lo que se cerró hoy está también en [hoy].
  final List<DiaServicio> hechos;

  bool get vacia => hoy.isEmpty && proximos.isEmpty && hechos.isEmpty;
}

/// Separa los días en hoy, próximos y hechos. En «hoy» va lo de la fecha y todo lo que aún hay que
/// resolver: lo que está en curso, sea de la fecha que sea, y lo atrasado. Lo que se cerró hoy se
/// queda ahí hasta mañana.
Agenda armarAgenda(List<DiaServicio> dias, String hoy) {
  final deHoy = <DiaServicio>[];
  final proximos = <DiaServicio>[];
  final hechos = <DiaServicio>[];
  for (final dia in dias) {
    final hecho = dia.estado == EstadoDia.ejecutado;
    final cierre = dia.finReal;
    final cerradoHoy = hecho && cierre != null && _enFecha(cierre) == hoy;
    if (hecho) hechos.add(dia);
    if (dia.fecha == hoy ||
        dia.estado == EstadoDia.enCurso ||
        cerradoHoy ||
        estaAtrasado(dia, hoy)) {
      deHoy.add(dia);
    } else if (!hecho) {
      proximos.add(dia);
    }
  }
  int porHorario(DiaServicio a, DiaServicio b) {
    final fecha = a.fecha.compareTo(b.fecha);
    return fecha != 0 ? fecha : (a.horaInicio ?? '').compareTo(b.horaInicio ?? '');
  }

  deHoy.sort(porHorario);
  proximos.sort(porHorario);
  hechos.sort((a, b) => porHorario(b, a));
  return Agenda(hoy: deHoy, proximos: proximos, hechos: hechos);
}

String _enFecha(DateTime momento) => momento.toLocal().toIso8601String().substring(0, 10);

/// El historial para la pantalla: lo que hay en el teléfono (con lo pendiente ya aplicado) y lo que
/// trajo el servidor, sin repetir y del más reciente al más antiguo. [q] filtra lo del teléfono; lo
/// traído ya viene filtrado.
List<FilaHistorial> juntarHistorial(
  List<DiaServicio> delTelefono,
  List<FilaHistorial> traidas,
  String q,
) {
  final buscado = _sinTildes(q);
  final porId = {
    for (final fila in traidas) fila.id: fila,
    for (final fila in delTelefono.map(FilaHistorial.deDia))
      if ([fila.cliente, fila.numeroInstalacion, fila.codigoActa, fila.actividad]
          .any((texto) => _sinTildes(texto).contains(buscado)))
        fila.id: fila,
  };
  return porId.values.toList()
    ..sort((a, b) {
      final fecha = b.fecha.compareTo(a.fecha);
      return fecha != 0 ? fecha : b.id.compareTo(a.id);
    });
}

String _sinTildes(String texto) {
  const con = 'áéíóúü';
  const sin = 'aeiouu';
  return texto.trim().toLowerCase().split('').map((letra) {
    final i = con.indexOf(letra);
    return i < 0 ? letra : sin[i];
  }).join();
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

/// Valida una cantidad escrita por el técnico y la devuelve sin ceros de más («3», «2.5»), o `null`.
String? normalizarCantidad(String texto) =>
    normalizarMonto(texto)?.replaceFirst(RegExp(r'\.?0+$'), '');

/// Cómo va un punto del informe: «Falta la foto», «Antes: lista · Después: falta», «2 fotos».
String detalleDePunto(Casillero c) {
  if (c.esVideo) return 'Se graba aparte; aquí solo se marca';
  if (c.esAntesDespues) {
    return 'Antes: ${c.tieneAntes ? 'lista' : 'falta'} · '
        'Después: ${c.tieneDespues ? 'lista' : 'falta'}';
  }
  if (c.fotos == 0) return c.obligatorio || c.esAgregado ? 'Falta la foto' : 'Opcional';
  final minimo = c.fotosMinimas > 1 ? ' de ${c.fotosMinimas}' : '';
  return '${c.fotos}$minimo ${c.fotos == 1 && minimo.isEmpty ? 'foto' : 'fotos'}';
}

/// «8 de 13 · faltan 5 obligatorias · 2 agregados».
String resumenInforme(DiaServicio dia) {
  final agregados = dia.puntos.length;
  if (dia.casilleros.isEmpty) {
    return switch (agregados) {
      0 => 'Agrega lo que haces, con su foto',
      1 => '1 trabajo agregado',
      _ => '$agregados trabajos agregados',
    };
  }
  return [
    resumenFotos(dia)!,
    if (agregados > 0) agregados == 1 ? '1 agregado' : '$agregados agregados',
  ].join(' · ');
}

/// «Ninguno informado», «1 informado», «2 informados».
String resumenAdicionales(DiaServicio dia) => switch (dia.adicionales.length) {
      0 => 'Ninguno informado',
      1 => '1 informado',
      final n => '$n informados',
    };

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

/// Fotos obligatorias que faltan para enviar el informe de este día. Se completan a lo largo del
/// servicio y se exigen en el último: las de «después» no existen antes.
int fotosQueFaltanParaEnviar(DiaServicio dia) =>
    dia.esUltimoDia ? fotosObligatoriasPendientes(dia) : 0;

/// Por qué el líder todavía no puede cerrar el día (`null` si puede). Cada día se cierra con el OK
/// del analista a lo que se hizo ese día.
String? motivoNoCerrar(DiaServicio dia) {
  final envio = dia.envio;
  if (envio != null && envio.tieneOk) return null;
  if (envio != null && !envio.devuelto) return 'Espera el OK del analista para cerrar.';
  if (fotosQueFaltanParaEnviar(dia) > 0) {
    return 'Completa las fotos obligatorias y envía el informe.';
  }
  if (envio != null) return 'Corrige el informe y envíalo de nuevo para cerrar.';
  return dia.tieneFotosDelDia
      ? 'Envía el informe: se cierra con el OK del analista.'
      : 'Toma las fotos de lo que hiciste y envía el informe.';
}

/// Si el informe del día está listo para enviarse: con al menos una foto de ese día, las
/// obligatorias completas si es el último, y sin otro envío en curso.
bool sePuedeEnviarInforme(DiaServicio dia, String hoy) =>
    sePuedeInformar(dia, hoy) &&
    (dia.envio == null || dia.envio!.devuelto) &&
    fotosQueFaltanParaEnviar(dia) == 0 &&
    dia.tieneFotosDelDia;

/// Aprobado, el informe ya no se cambia desde la app.
bool sePuedeCorregir(DiaServicio dia, String hoy) =>
    sePuedeInformar(dia, hoy) && !(dia.envio?.aprobado ?? false);

/// Registros que todavía no deben salir porque faltan subir fotos del informe, y el día cuyas fotos
/// esperan. El servidor revisa que el informe esté completo, así que el envío, el OK y el cierre que
/// le siguen salen después de ellas; y lo de los días siguientes del servicio, después de ese
/// cierre. Lo demás del mismo día (gastos, incidentes) no espera.
Map<String, int> enEsperaDeFotos(List<Operacion> pendientes, List<FotoLocal> fotos) {
  final diaEnEspera = <int, int>{};
  final espera = <String, int>{};
  for (final (i, op) in pendientes.indexed) {
    final servicio = op.servicioId;
    if (op.tipo == TipoOperacion.enviarInforme && !diaEnEspera.containsKey(servicio)) {
      // Un día con registros después de este envío espera su turno, y sus fotos también: contarlas
      // aquí dejaría a cada uno esperando al otro.
      final siguientes = {
        for (final otra in pendientes.skip(i + 1))
          if (otra.servicioId == servicio && otra.diaId != op.diaId) otra.diaId,
      };
      final faltan = fotos.any((f) =>
          f.pendiente &&
          f.esDelInforme &&
          f.servicioId == servicio &&
          !siguientes.contains(f.diaId));
      if (faltan) diaEnEspera[servicio] = op.diaId;
    }
    final dia = diaEnEspera[servicio];
    if (dia == null) continue;
    final delCierre = switch (op.tipo) {
      TipoOperacion.enviarInforme || TipoOperacion.okInterno || TipoOperacion.cerrarDia => true,
      _ => false,
    };
    if (op.diaId != dia || delCierre) espera[op.id] = dia;
  }
  return espera;
}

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
