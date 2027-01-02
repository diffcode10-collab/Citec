import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/campo_texto.dart';
import '../ui/comunes.dart';
import 'adicionales.dart';
import 'envio_informe.dart';
import 'fotos.dart';
import 'incidentes.dart';
import 'informe.dart';

/// Un día de servicio. Cambia con su estado: programado (cómo llegar y entrar), en curso
/// (reloj y tareas) o culminado (resumen). El líder inicia, cierra y registra gastos; el informe,
/// los adicionales y los incidentes son de toda la cuadrilla.
class PantallaDetalle extends StatelessWidget {
  const PantallaDetalle({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    if (dia == null) {
      return const Scaffold(
        body: Column(children: [
          Cabecera(titulo: 'Servicio'),
          Padding(
            padding: EdgeInsets.all(16),
            child: Aviso(
              titulo: 'Este servicio ya no está en tu lista.',
              texto: 'La oficina lo reprogramó o lo asignó a otra cuadrilla.',
            ),
          ),
        ]),
      );
    }

    final motivo = motivoNoIniciar(dia, estado.dias);
    final rechazadas = estado.operacionesDe(dia.id).where((o) => o.rechazada).toList();
    final total = totalGastos(dia.gastos);
    final apoyo = [
      dia.actividad,
      'Instalación ${dia.numeroInstalacion}',
      if (dia.total > 1) 'Día ${dia.numero} de ${dia.total}',
    ].join(' · ');

    void irAGastos() => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => PantallaGastos(diaId: dia.id)),
        );

    final rechazos = [
      for (final op in rechazadas)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
          child: Aviso.error(
            titulo: '${TipoOperacion.nombre(op.tipo)} no aceptado.',
            texto: op.error ?? 'El servidor no aceptó el registro.',
            accion: Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                style: TextButton.styleFrom(
                  foregroundColor: Marca.error,
                  padding: EdgeInsets.zero,
                ),
                onPressed: () => estado.descartar(op),
                child: const Text('Entendido, quitar'),
              ),
            ),
          ),
        ),
    ];

    final lineaGastos = Linea(
      inicio: const Redondo(Icons.receipt_long_outlined),
      titulo: 'Gastos',
      detalle: dia.gastos.isEmpty
          ? 'Ninguno registrado'
          : '${dia.gastos.length == 1 ? '1 registrado' : '${dia.gastos.length} registrados'} · $total',
      alTocar: irAGastos,
    );

    final faltanFotos = fotosObligatoriasPendientes(dia);
    final noCerrar = motivoNoCerrar(dia);
    final puedeInformar = sePuedeInformar(dia, estado.hoy);
    final porEnviar = sePuedeEnviarInforme(dia, estado.hoy);

    void irAlInforme() => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => PantallaInforme(diaId: dia.id)),
        );

    void irAlCierre() => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => PantallaCierre(diaId: dia.id)),
        );

    final lineaInforme = Linea(
      inicio: faltanFotos > 0
          ? const Redondo.aviso(Icons.build_outlined)
          : dia.informe.isEmpty
              ? const Redondo(Icons.build_outlined)
              : const Redondo.ok(Icons.build_outlined),
      titulo: 'Trabajos realizados',
      detalle: resumenInforme(dia),
      alTocar: irAlInforme,
    );

    final lineaAdicionales = Linea(
      inicio: dia.adicionales.isEmpty
          ? const Redondo.gris(Icons.playlist_add_rounded)
          : const Redondo(Icons.playlist_add_rounded),
      titulo: 'Adicionales',
      detalle: resumenAdicionales(dia),
      alTocar: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => PantallaAdicionales(diaId: dia.id)),
      ),
    );

    final lineaIncidentes = Linea(
      inicio: dia.incidentes.isEmpty
          ? const Redondo.gris(Icons.warning_amber_rounded)
          : const Redondo.aviso(Icons.warning_amber_rounded),
      titulo: 'Incidentes',
      detalle: resumenIncidentes(dia),
      alTocar: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => PantallaIncidentes(diaId: dia.id)),
      ),
    );

    final tareas = [
      EstadoDelEnvio(dia: dia),
      lineaInforme,
      lineaAdicionales,
      if (dia.soyLider) lineaGastos,
      lineaIncidentes,
    ];

    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: dia.cliente, apoyo: apoyo),
        if (dia.estado == EstadoDia.enCurso) ...[_Reloj(dia: dia), const FranjaSync()],
        Expanded(
          child: ListView(
            padding: const EdgeInsets.only(bottom: 24),
            children: switch (dia.estado) {
              EstadoDia.programado => [
                  ...rechazos,
                  if (dia.sinEjecutar case final informe?)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                      child: Aviso(
                        icono: Icons.event_repeat_outlined,
                        titulo: switch ((informe.porReprogramar, dia.soyLider)) {
                          (true, true) => 'Pediste que se reprograme.',
                          (true, false) => 'El líder pidió que se reprograme.',
                          (false, true) => 'Informaste que no se ejecutó.',
                          (false, false) => 'El líder informó que no se ejecutó.',
                        },
                        texto: [
                          '${informe.motivo}\nLa oficina decidirá la nueva fecha.',
                          if (dia.soyLider) 'Si al final se puede trabajar, vuelve a iniciarlo.',
                        ].join(' '),
                      ),
                    ),
                  if (dia.sinEjecutar == null && estaAtrasado(dia, estado.hoy))
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                      child: Aviso(
                        icono: Icons.schedule_rounded,
                        titulo: 'Este día era el ${fechaLarga(dia.fecha).toLowerCase()}.',
                        texto: dia.soyLider
                            ? 'Inícialo si lo van a trabajar ahora, o pide a la oficina que lo '
                                'reprograme.'
                            : 'Sigue pendiente hasta que se trabaje o la oficina lo reprograme.',
                      ),
                    ),
                  if (motivo != null && dia.soyLider)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                      child: Aviso(titulo: 'Todavía no se puede iniciar.', texto: motivo),
                    ),
                  if (puedeInformar) ...tareas,
                  ..._datosInstalacion(context, dia),
                ],
              EstadoDia.enCurso => [
                  ...rechazos,
                  ...tareas,
                  Linea(
                    inicio: const Redondo.gris(Icons.propane_tank_outlined),
                    titulo: 'Datos de la instalación',
                    detalle: 'Dirección, tanques, contacto y acceso',
                    conBorde: false,
                    alTocar: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => _PantallaDatos(diaId: dia.id)),
                    ),
                  ),
                ],
              _ => [
                  ...rechazos,
                  const Seccion('Resumen'),
                  DosDatos(
                    Dato('Inicio', dia.inicioReal == null ? '—' : horaDe(dia.inicioReal!)),
                    Dato('Culminación', dia.finReal == null ? '—' : horaDe(dia.finReal!)),
                  ),
                  if (dia.realizado != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                      child: Dato('Lo realizado', dia.realizado!),
                    ),
                  const Divider(),
                  ...tareas,
                  ..._datosInstalacion(context, dia),
                ],
            },
          ),
        ),
        if (dia.soyLider && !dia.soloConsulta)
          PieFijo(
            hijos: switch (dia.estado) {
              EstadoDia.programado => [
                  FilledButton(
                    onPressed: motivo == null ? () => _iniciar(context, dia) : null,
                    child: Text(accionDia('Iniciar', dia)),
                  ),
                ],
              EstadoDia.enCurso => [
                  if (noCerrar != null)
                    Text(
                      noCerrar,
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13.5, color: Marca.textoSuave),
                    ),
                  if (porEnviar) BotonEnviarInforme(dia: dia),
                  // Se puede entrar aunque falte algo: el día también se cierra sin ejecutar.
                  if (noCerrar != null)
                    OutlinedButton(
                      onPressed: irAlCierre,
                      child: Text(accionDia('Cerrar', dia)),
                    )
                  else
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: Marca.exito),
                      onPressed: irAlCierre,
                      icon: const Icon(Icons.check_rounded),
                      label: Text(accionDia('Cerrar', dia)),
                    ),
                ],
              _ => [
                  OutlinedButton.icon(
                    onPressed: irAGastos,
                    icon: const Icon(Icons.receipt_long_outlined, size: 20),
                    label: const Text('Ver o registrar gastos'),
                  ),
                ],
            },
          ),
        // A un compañero lo que le toca es el informe.
        if (!dia.soyLider && puedeInformar)
          PieFijo(hijos: [
            FilledButton.icon(
              onPressed: irAlInforme,
              icon: const Icon(Icons.build_outlined, size: 20),
              label: Text(
                dia.estado == EstadoDia.ejecutado ? 'Ver el informe' : 'Llenar el informe',
              ),
            ),
          ]),
      ]),
    );
  }

  static Future<void> _iniciar(BuildContext context, DiaServicio dia) async {
    final estado = Alcance.leer(context);
    final confirma = await showDialog<bool>(
      context: context,
      builder: (dialogo) => AlertDialog(
        title: Text('¿${accionDia('Iniciar', dia)}?'),
        content: Text('Se registrará el inicio en ${dia.cliente} con la hora de ahora.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogo, false),
            child: const Text('Todavía no'),
          ),
          TextButton(onPressed: () => Navigator.pop(dialogo, true), child: const Text('Iniciar')),
        ],
      ),
    );
    if (confirma == true) await estado.iniciarDia(dia);
  }
}

/// Programación, dirección, tanques, cuadrilla y contacto.
List<Widget> _datosInstalacion(BuildContext context, DiaServicio dia) => [
      const Seccion('Programación'),
      DosDatos(
        Dato('Horario', dia.horario?.replaceFirst('–', 'a').replaceFirst('-', 'a') ?? 'Sin hora'),
        Dato('Vehículo', dia.vehiculo ?? '—'),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        child: Dato(
          'Dirección',
          [dia.direccion ?? 'Sin dirección registrada', ?dia.zona].join(', '),
        ),
      ),
      if (dia.personal.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          child: Dato(
            'Personal',
            dia.personal.map((p) => p.esLider ? '${p.nombre} (líder)' : p.nombre).join(', '),
          ),
        ),
      if (dia.condicionHoraria != null)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          child: Dato('Condición horaria', dia.condicionHoraria!),
        ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: OutlinedButton.icon(
          onPressed: dia.tieneUbicacion ? () => _abrirMapa(context, dia) : null,
          icon: const Icon(Icons.directions_outlined, size: 20),
          label: Text(dia.tieneUbicacion ? 'Cómo llegar' : 'Sin ubicación registrada'),
        ),
      ),
      for (final (titulo, texto) in [
        ('Indicaciones:', dia.indicaciones),
        ('Acceso:', dia.observacionesInstalacion),
        ('Observaciones:', dia.observacionesServicio),
      ])
        if (texto != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
            child: Aviso.info(titulo: titulo, texto: texto),
          ),
      if (dia.tanques.isNotEmpty) ...[
        Seccion(dia.tanques.length == 1 ? 'Tanque' : 'Tanques'),
        for (final (i, tanque) in dia.tanques.indexed)
          Linea(
            inicio: tanque.delServicio
                ? const Redondo(Icons.propane_tank_outlined)
                : const Redondo.gris(Icons.propane_tank_outlined),
            titulo: 'Tanque ${i + 1} · ${galones(tanque.capacidadGal)} gal',
            detalle: [
              'Serie ${tanque.serie}',
              ?tanque.fabricante,
              if (dia.tanques.length > 1 && tanque.delServicio) 'de este servicio',
            ].join(' · '),
          ),
      ],
      if (dia.contactoNombre != null || dia.contactoTelefono != null) ...[
        const Seccion('Contacto'),
        Linea(
          titulo: dia.contactoNombre ?? 'Contacto en el sitio',
          detalle: dia.contactoTelefono,
          conBorde: false,
          fin: dia.contactoTelefono == null
              ? null
              : IconButton(
                  tooltip: 'Llamar',
                  style: IconButton.styleFrom(
                    backgroundColor: Marca.azulSuave,
                    foregroundColor: Marca.azul,
                    minimumSize: const Size(48, 48),
                  ),
                  icon: const Icon(Icons.call_outlined, size: 20),
                  onPressed: () => _llamar(context, dia.contactoTelefono!),
                ),
        ),
      ],
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
        child: Text(
          'Acta ${dia.codigoActa}',
          style: TextStyle(fontSize: 13, color: Marca.textoTenue),
        ),
      ),
    ];

Future<void> _abrirMapa(BuildContext context, DiaServicio dia) async {
  final lat = dia.latitud, lon = dia.longitud;
  final destinos = <Uri>[
    if (lat != null && lon != null)
      Uri.parse('geo:$lat,$lon?q=$lat,$lon(${Uri.encodeComponent(dia.cliente)})'),
    if (lat != null && lon != null)
      Uri.parse('https://www.google.com/maps/search/?api=1&query=$lat,$lon'),
    if (dia.enlaceMapa != null) ?Uri.tryParse(dia.enlaceMapa!),
  ];
  for (final destino in destinos) {
    try {
      if (await launchUrl(destino, mode: LaunchMode.externalApplication)) return;
    } on PlatformException {
      // Sin una app que abra este enlace: se prueba el siguiente.
    }
  }
  if (context.mounted) avisar(context, 'No se encontró una aplicación de mapas en el teléfono.');
}

Future<void> _llamar(BuildContext context, String telefono) async {
  final numero = telefono.replaceAll(RegExp(r'[^0-9+]'), '');
  try {
    if (await launchUrl(Uri(scheme: 'tel', path: numero))) return;
  } on PlatformException {
    // Cae al aviso de abajo.
  }
  if (context.mounted) avisar(context, 'No se pudo abrir el marcador. Número: $telefono');
}

/// Los datos de la instalación, a un toque, mientras el servicio está en curso.
class _PantallaDatos extends StatelessWidget {
  const _PantallaDatos({required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final dia = Alcance.de(context).dia(diaId);
    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Datos de la instalación', apoyo: dia?.cliente),
        if (dia != null)
          Expanded(
            child: ListView(
              padding: const EdgeInsets.only(bottom: 24),
              children: _datosInstalacion(context, dia),
            ),
          ),
      ]),
    );
  }
}

/// Reloj del servicio en curso: desde cuándo, cuánto lleva y hasta cuándo estaba programado.
class _Reloj extends StatefulWidget {
  const _Reloj({required this.dia});

  final DiaServicio dia;

  @override
  State<_Reloj> createState() => _RelojState();
}

class _RelojState extends State<_Reloj> {
  late final Timer _tic;

  @override
  void initState() {
    super.initState();
    _tic = Timer.periodic(const Duration(seconds: 20), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _tic.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final inicio = widget.dia.inicioReal;
    return Container(
      width: double.infinity,
      color: Marca.azulNoche,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(
          inicio == null ? 'En curso' : 'En curso desde las ${horaDe(inicio)}',
          style: TextStyle(fontSize: 13, color: Marca.sobreBarra),
        ),
        Text(
          inicio == null ? '—' : duracion(DateTime.now().difference(inicio)),
          style: const TextStyle(
            fontFamily: 'Poppins',
            fontWeight: FontWeight.w600,
            fontSize: 34,
            height: 1.2,
            color: Colors.white,
            fontFeatures: cifras,
          ),
        ),
        if (widget.dia.horaFin != null)
          Text(
            'Programado hasta las ${widget.dia.horaFin}',
            style: TextStyle(fontSize: 13.5, color: Marca.sobreBarra),
          ),
      ]),
    );
  }
}

/// Gastos del día: lo registrado y el acceso para agregar otro.
class PantallaGastos extends StatelessWidget {
  const PantallaGastos({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    final gastos = dia?.gastos ?? const <GastoCampo>[];
    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Gastos', apoyo: dia?.cliente),
        Expanded(
          child: ListView(padding: EdgeInsets.zero, children: [
            if (gastos.isEmpty)
              Padding(
                padding: EdgeInsets.fromLTRB(32, 56, 32, 0),
                child: Text(
                  'Todavía no registras gastos en este servicio.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 15.5, color: Marca.textoSuave),
                ),
              ),
            for (final gasto in gastos)
              Linea(
                inicio: estado.gastoPorEnviar(gasto)
                    ? const Redondo.aviso(Icons.receipt_long_outlined)
                    : const Redondo.ok(Icons.check_rounded),
                titulo: gasto.descripcion,
                detalle: estado.gastoPorEnviar(gasto) ? 'Por enviar' : 'Enviado',
                fin: Text(
                  gasto.montoConSimbolo,
                  style: const TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w600,
                    fontFeatures: cifras,
                  ),
                ),
              ),
            if (gastos.isNotEmpty)
              Container(
                color: Marca.fondo,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                child: Row(children: [
                  Expanded(
                    child: Text('Total', style: TextStyle(fontSize: 14.5, color: Marca.textoSuave)),
                  ),
                  Text(
                    totalGastos(gastos)!,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      color: Marca.texto,
                      fontFeatures: cifras,
                    ),
                  ),
                ]),
              ),
          ]),
        ),
        if (dia != null && !dia.soloConsulta)
          PieFijo(hijos: [
            FilledButton.icon(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => PantallaGasto(diaId: diaId)),
              ),
              icon: const Icon(Icons.add_rounded),
              label: const Text('Registrar gasto'),
            ),
          ]),
      ]),
    );
  }
}

/// Registrar gasto: concepto, monto y un detalle opcional.
class PantallaGasto extends StatefulWidget {
  const PantallaGasto({super.key, required this.diaId});

  final int diaId;

  @override
  State<PantallaGasto> createState() => _PantallaGastoState();
}

class _PantallaGastoState extends State<PantallaGasto> with FotoDeFormulario {
  static const _otro = 'Otro';

  final _otroConcepto = TextEditingController();
  final _detalle = TextEditingController();
  final _monto = TextEditingController();
  String? _concepto;
  String _moneda = 'PEN';
  String _pagador = 'LIDER';
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _otroConcepto.dispose();
    _detalle.dispose();
    _monto.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final estado = Alcance.leer(context);
    final dia = estado.dia(widget.diaId);
    final concepto = _concepto == _otro ? _otroConcepto.text.trim() : _concepto;
    final monto = normalizarMonto(_monto.text);
    String? error;
    if (concepto == null || concepto.length < 2) {
      error = 'Elige o escribe en qué se gastó.';
    } else if (monto == null) {
      error = 'Escribe un monto mayor que cero, con hasta dos decimales.';
    }
    if (error != null || dia == null) {
      final mensaje = error ?? 'Este servicio ya no está en tu lista.';
      setState(() => _error = mensaje);
      // Con el teclado abierto el aviso del formulario puede quedar tapado.
      avisar(context, mensaje);
      return;
    }
    setState(() => _guardando = fotoUsada = true);
    final navegador = Navigator.of(context);
    final mensajero = ScaffoldMessenger.of(context);
    await estado.registrarGasto(
      dia,
      concepto: concepto!,
      detalle: _detalle.text,
      monto: monto!,
      moneda: _moneda,
      pagador: _pagador,
      comprobante: foto,
    );
    navegador.pop();
    mensajero
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Gasto guardado.')));
  }

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final conceptos = [...estado.conceptosGasto, _otro];
    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Registrar gasto', apoyo: estado.dia(widget.diaId)?.cliente),
        Expanded(
          child: ListView(padding: const EdgeInsets.all(16), children: [
            Campo(
              etiqueta: 'Concepto',
              hijo: DropdownButtonFormField<String>(
                initialValue: _concepto,
                isExpanded: true,
                style: TextStyle(fontSize: 16, color: Marca.texto),
                hint: Text(
                  'Elige uno',
                  style: TextStyle(fontSize: 16, color: Marca.textoTenue),
                ),
                icon: const Icon(Icons.expand_more_rounded),
                items: [
                  for (final c in conceptos) DropdownMenuItem(value: c, child: Text(c)),
                ],
                onChanged: (valor) => setState(() {
                  _concepto = valor;
                  _error = null;
                }),
              ),
            ),
            if (_concepto == _otro)
              Campo(
                etiqueta: '¿Cuál?',
                hijo: TextField(
                  controller: _otroConcepto,
                  maxLength: 120,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: const InputDecoration(counterText: ''),
                ),
              ),
            Campo(
              etiqueta: 'Monto',
              hijo: Row(children: [
                Expanded(
                  child: TextField(
                    controller: _monto,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
                    style: const TextStyle(fontSize: 17, fontFeatures: cifras),
                    decoration: InputDecoration(
                      prefixText: _moneda == 'USD' ? 'US\$ ' : 'S/ ',
                      hintText: '0.00',
                    ),
                    onChanged: (_) => _error == null ? null : setState(() => _error = null),
                  ),
                ),
                const SizedBox(width: 10),
                SegmentedButton<String>(
                  showSelectedIcon: false,
                  style: SegmentedButton.styleFrom(
                    minimumSize: const Size(52, 52),
                    selectedBackgroundColor: Marca.azulClaro,
                    selectedForegroundColor: Marca.azul,
                    side: BorderSide(color: Marca.bordeCampo),
                  ),
                  segments: const [
                    ButtonSegment(value: 'PEN', label: Text('S/')),
                    ButtonSegment(value: 'USD', label: Text('US\$')),
                  ],
                  selected: {_moneda},
                  onSelectionChanged: (valor) => setState(() => _moneda = valor.first),
                ),
              ]),
            ),
            Campo(
              etiqueta: '¿Quién pagó?',
              ayuda: _pagador == 'LIDER'
                  ? 'Si lo pagaste tú, CITEC te lo repone al rendir.'
                  : 'Se descuenta de lo que CITEC te depositó.',
              hijo: SizedBox(
                width: double.infinity,
                child: SegmentedButton<String>(
                  showSelectedIcon: false,
                  style: SegmentedButton.styleFrom(
                    minimumSize: const Size(52, 52),
                    selectedBackgroundColor: Marca.azulClaro,
                    selectedForegroundColor: Marca.azul,
                    side: BorderSide(color: Marca.bordeCampo),
                  ),
                  segments: const [
                    ButtonSegment(value: 'LIDER', label: Text('Yo lo pagué')),
                    ButtonSegment(value: 'DEPOSITO', label: Text('Me depositaron')),
                  ],
                  selected: {_pagador},
                  onSelectionChanged: (valor) => setState(() => _pagador = valor.first),
                ),
              ),
            ),
            CampoFoto(
              etiqueta: 'Comprobante (opcional)',
              ayuda: 'Foto de la boleta, la factura o el recibo.',
              boton: 'Tomar foto del comprobante',
              foto: foto,
              alFotografiar: () => fotografiar(widget.diaId, 'Comprobante del gasto'),
            ),
            Campo(
              etiqueta: 'Detalle (opcional)',
              hijo: TextField(
                controller: _detalle,
                maxLength: 170,
                minLines: 2,
                maxLines: 3,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  hintText: 'Por ejemplo: peaje de ida',
                  counterText: '',
                ),
              ),
            ),
            if (_error != null) Aviso.error(texto: _error!),
          ]),
        ),
        PieFijo(hijos: [
          FilledButton(
            onPressed: _guardando ? null : _guardar,
            child: const Text('Guardar gasto'),
          ),
        ]),
      ]),
    );
  }
}

/// Cierre: el resultado del día, un resumen para revisar y las observaciones para el analista.
class PantallaCierre extends StatefulWidget {
  const PantallaCierre({super.key, required this.diaId});

  final int diaId;

  @override
  State<PantallaCierre> createState() => _PantallaCierreState();
}

class _PantallaCierreState extends State<PantallaCierre> {
  static const _ejecutado = TipoOperacion.cerrarDia;

  final _realizado = TextEditingController();
  final _motivo = TextEditingController();
  String _resultado = _ejecutado;
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _realizado.dispose();
    _motivo.dispose();
    super.dispose();
  }

  Future<void> _informar(DiaServicio dia) async {
    if (_motivo.text.trim().length < 3) {
      const mensaje = 'Escribe el motivo.';
      setState(() => _error = mensaje);
      avisar(context, mensaje);
      return;
    }
    setState(() => _guardando = true);
    final navegador = Navigator.of(context);
    final mensajero = ScaffoldMessenger.of(context);
    await Alcance.leer(context)
        .informarSinEjecutar(dia, resultado: _resultado, motivo: _motivo.text);
    navegador.pop();
    mensajero
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Guardado. La oficina decidirá qué sigue.')));
  }

  /// «Falta el día 2: 08/01.»
  static String _loQueQueda(DiaServicio dia, List<DiaServicio> dias) {
    final siguiente = dias
        .where((d) => d.servicioId == dia.servicioId && d.numero == dia.numero + 1)
        .firstOrNull;
    final faltan = dia.total - dia.numero;
    if (siguiente == null) return faltan == 1 ? 'Falta 1 día.' : 'Faltan $faltan días.';
    final [_, mes, numero] = siguiente.fecha.split('-');
    return 'Sigue el día ${siguiente.numero} de ${dia.total}: $numero/$mes.';
  }

  Future<void> _culminar(DiaServicio dia) async {
    setState(() => _guardando = true);
    final dias = Alcance.leer(context).dias;
    final navegador = Navigator.of(context);
    final mensajero = ScaffoldMessenger.of(context);
    await Alcance.leer(context).cerrarDia(dia, realizado: _realizado.text);
    navegador.pop();
    mensajero
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            dia.esUltimoDia
                ? 'Servicio culminado.'
                : 'Día ${dia.numero} cerrado. ${_loQueQueda(dia, dias)}',
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(widget.diaId);
    if (dia == null) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Cerrar servicio')]));
    }
    final seEjecuto = _resultado == _ejecutado;
    final noCerrar = seEjecuto ? motivoNoCerrar(dia) : null;
    return Scaffold(
      body: Column(children: [
        Cabecera(
          titulo: dia.total > 1 ? 'Cerrar el día ${dia.numero}' : 'Cerrar servicio',
          apoyo: dia.cliente,
        ),
        Expanded(
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            const Seccion('Resultado'),
            RadioGroup<String>(
              groupValue: _resultado,
              onChanged: (valor) => setState(() {
                _resultado = valor ?? _ejecutado;
                _error = null;
              }),
              child: const Column(children: [
                _Resultado(valor: _ejecutado, titulo: 'Ejecutado'),
                _Resultado(
                  valor: TipoOperacion.noEjecutado,
                  titulo: 'No ejecutado',
                  detalle: 'Se llegó, pero no se hizo el trabajo',
                ),
                _Resultado(
                  valor: TipoOperacion.reprogramar,
                  titulo: 'Hay que reprogramar',
                  detalle: 'La oficina decide la nueva fecha',
                ),
              ]),
            ),
            if (!seEjecuto)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                child: Campo(
                  etiqueta: 'Motivo',
                  hijo: CampoTexto(
                    controlador: _motivo,
                    pista: 'Por ejemplo: el cliente no dio acceso',
                    maximo: 1000,
                    error: _error,
                    alCambiar: (_) => _error == null ? null : setState(() => _error = null),
                  ),
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: Aviso.info(
                texto: !seEjecuto
                    ? 'El día vuelve a la oficina con tu motivo y la hora en que lo iniciaste.'
                    : dia.esUltimoDia
                    ? 'Al culminar, el servicio queda ejecutado. No se puede deshacer desde la app.'
                    : 'Cierras solo el día ${dia.numero}. ${_loQueQueda(dia, estado.dias)} '
                        'El cierre no se puede deshacer desde la app.',
              ),
            ),
            const Seccion('Resumen'),
            DosDatos(
              Dato('Inicio', dia.inicioReal == null ? '—' : horaDe(dia.inicioReal!)),
              Dato('Cierre', horaDe(DateTime.now())),
            ),
            DosDatos(
              Dato('Gastos', totalGastos(dia.gastos) ?? 'Ninguno'),
              Dato('Día', '${dia.numero} de ${dia.total}'),
            ),
            if (dia.informe.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: Dato('Trabajos realizados', resumenInforme(dia)),
              ),
            if (dia.incidentes.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: Dato('Incidentes', resumenIncidentes(dia)),
              ),
            if (dia.adicionales.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: Dato('Adicionales', resumenAdicionales(dia)),
              ),
            if (seEjecuto)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
                child: Campo(
                  etiqueta: '¿Qué se hizo? (opcional)',
                  ayuda: 'Le sirve a tu analista para el informe.',
                  hijo: CampoTexto(
                    controlador: _realizado,
                    pista: 'Algo que el analista deba saber',
                    maximo: 2000,
                    lineas: 3,
                    lineasMaximas: 6,
                  ),
                ),
              ),
          ]),
        ),
        PieFijo(hijos: [
          if (noCerrar != null)
            Text(
              noCerrar,
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13.5, color: Marca.textoSuave),
            ),
          if (seEjecuto)
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: Marca.exito),
              onPressed: _guardando || noCerrar != null ? null : () => _culminar(dia),
              icon: const Icon(Icons.check_rounded),
              label: Text(dia.esUltimoDia ? 'Culminar servicio' : 'Cerrar el día ${dia.numero}'),
            )
          else
            FilledButton(
              onPressed: _guardando ? null : () => _informar(dia),
              child: const Text('Informar a la oficina'),
            ),
        ]),
      ]),
    );
  }
}

/// Una opción del resultado. Toda la fila responde al toque.
class _Resultado extends StatelessWidget {
  const _Resultado({required this.valor, required this.titulo, this.detalle});

  final String valor;
  final String titulo;
  final String? detalle;

  @override
  Widget build(BuildContext context) => RadioListTile<String>(
        value: valor,
        activeColor: Marca.azul,
        contentPadding: const EdgeInsets.symmetric(horizontal: 8),
        title: Text(
          titulo,
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: Marca.texto),
        ),
        subtitle: detalle == null
            ? null
            : Text(detalle!, style: TextStyle(fontSize: 14, color: Marca.textoSuave)),
      );
}
