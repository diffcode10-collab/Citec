import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/campo_texto.dart';
import '../ui/comunes.dart';
import 'envio_informe.dart';
import 'fotos.dart';

/// Trabajos realizados: el informe del servicio, punto por punto. La plantilla de la actividad da
/// las pautas y el técnico agrega lo que ella no pide. Lo que se envía llega al acta de liquidación
/// del analista.
class PantallaInforme extends StatelessWidget {
  const PantallaInforme({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    if (dia == null) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Trabajos realizados')]));
    }
    final puede = sePuedeCorregir(dia, estado.hoy);
    final porEnviar = sePuedeEnviarInforme(dia, estado.hoy);
    final aprobado = dia.envio?.aprobado ?? false;
    final siguiente = siguienteFoto(dia);
    final conPlantilla = dia.casilleros.isNotEmpty;

    void ir(Widget pantalla) =>
        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => pantalla));

    Widget fila(Casillero punto, {int? numero}) => _FilaPunto(
          numero: numero,
          punto: punto,
          porEnviar: estado.fotosDe(dia.servicioId).where((f) => f.pendiente && f.esDe(punto)).length,
          miniatura: punto.tomas.reversed.map(estado.archivoDe).nonNulls.firstOrNull,
          alTocar: punto.esVideo
              ? !puede
                  ? null
                  : () => estado.marcarVideo(dia, punto, grabado: !punto.verificado)
              // Sin fotos todavía, lo que toca es tomarla; con fotos, verlas.
              : puede && punto.tomas.isEmpty && !punto.esAgregado
                  ? () => ir(PantallaCamara(diaId: dia.id, clave: punto.clave, seguir: true))
                  : () => ir(PantallaPunto(diaId: dia.id, clave: punto.clave)),
        );

    void agregar() => ir(PantallaAgregarTrabajo(diaId: dia.id));

    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Trabajos realizados', apoyo: resumenInforme(dia)),
        const FranjaSync(),
        Expanded(
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            EstadoDelEnvio(dia: dia),
            for (final (i, punto) in dia.casilleros.indexed) fila(punto, numero: i + 1),
            if (dia.puntos.isNotEmpty) Seccion(conPlantilla ? 'Agregados' : 'Lo que se hizo'),
            for (final punto in dia.puntos) fila(punto),
            if (!aprobado && !dia.soloConsulta)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                child: Aviso.info(
                  texto: !puede
                      ? dia.soyLider
                          ? 'Inicia el día para empezar a llenar el informe.'
                          : 'El informe se llena desde el día del servicio.'
                      : conPlantilla
                          ? 'Si hiciste algo que no está en la lista, agrégalo como otro trabajo. '
                              'Todo se guarda en el teléfono y se envía solo cuando hay señal.'
                          : 'Agrega cada trabajo que haces con sus fotos de antes y después. '
                              'Todo se guarda en el teléfono y se envía solo cuando hay señal.',
                ),
              ),
          ]),
        ),
        if (puede)
          PieFijo(hijos: [
            if (porEnviar) ...[
              BotonEnviarInforme(dia: dia),
              OutlinedButton.icon(
                onPressed: agregar,
                icon: const Icon(Icons.add_rounded),
                label: const Text('Agregar otro trabajo'),
              ),
            ] else if (siguiente != null) ...[
              FilledButton.icon(
                onPressed: () =>
                    ir(PantallaCamara(diaId: dia.id, clave: siguiente.clave, seguir: true)),
                icon: const Icon(Icons.photo_camera_outlined),
                label: const Text('Tomar la siguiente foto'),
              ),
              OutlinedButton.icon(
                onPressed: agregar,
                icon: const Icon(Icons.add_rounded),
                label: const Text('Agregar otro trabajo'),
              ),
            ] else
              FilledButton.icon(
                onPressed: agregar,
                icon: const Icon(Icons.add_rounded),
                label: Text(dia.informe.isEmpty ? 'Agregar un trabajo' : 'Agregar otro trabajo'),
              ),
          ]),
      ]),
    );
  }
}

class _FilaPunto extends StatelessWidget {
  const _FilaPunto({
    required this.numero,
    required this.punto,
    required this.porEnviar,
    required this.miniatura,
    required this.alTocar,
  });

  /// Orden en la plantilla; los agregados no llevan.
  final int? numero;
  final Casillero punto;
  final int porEnviar;
  final File? miniatura;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final detalle = [
      detalleDePunto(punto),
      if (porEnviar > 0) '$porEnviar por enviar',
      if (!punto.obligatorio && !punto.esAgregado && punto.fotos > 0) 'opcional',
    ].join(' · ');
    final ruta = miniatura;
    return Semantics(
      button: alTocar != null,
      label: '${numero == null ? '' : '$numero. '}${punto.descripcion}. $detalle',
      excludeSemantics: true,
      child: Linea(
        inicio: _Marca(numero: numero, listo: punto.completo, tenue: !punto.obligatorio),
        titulo: punto.descripcion,
        detalle: detalle,
        fin: punto.esVideo
            ? Checkbox(
                value: punto.verificado,
                onChanged: alTocar == null ? null : (_) => alTocar!(),
              )
            : ruta != null
                ? ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Image.file(
                      ruta,
                      width: 44,
                      height: 44,
                      fit: BoxFit.cover,
                      cacheWidth: 132,
                      errorBuilder: (_, _, _) => Icon(Icons.photo_outlined, color: Marca.azul),
                    ),
                  )
                : punto.fotos > 0
                    ? null
                    : Icon(Icons.photo_camera_outlined, color: Marca.azul),
        alTocar: alTocar,
      ),
    );
  }
}

/// Número del punto; en verde con check cuando ya está completo.
class _Marca extends StatelessWidget {
  const _Marca({required this.numero, required this.listo, required this.tenue});

  final int? numero;
  final bool listo;
  final bool tenue;

  @override
  Widget build(BuildContext context) => Container(
        width: 36,
        height: 36,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: listo ? Marca.exitoSuave : (tenue ? Marca.gris : Marca.azulSuave),
        ),
        child: listo
            ? Icon(Icons.check_rounded, size: 20, color: Marca.exito)
            : numero == null
                ? Icon(Icons.build_outlined, size: 18, color: Marca.textoSuave)
                : Text(
                    '$numero',
                    style: TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w600,
                      color: tenue ? Marca.textoSuave : Marca.azul,
                      fontFeatures: cifras,
                    ),
                  ),
      );
}

/// Un punto del informe con sus fotos: lo que muestra cada una, quién la tomó y cómo corregirla.
class PantallaPunto extends StatelessWidget {
  const PantallaPunto({super.key, required this.diaId, required this.clave});

  final int diaId;
  final String clave;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    final punto = dia?.informe.where((c) => c.clave == clave).firstOrNull;
    if (dia == null || punto == null) {
      return const Scaffold(
        body: Column(children: [
          Cabecera(titulo: 'Trabajos realizados'),
          Padding(
            padding: EdgeInsets.all(16),
            child: Aviso(texto: 'Este trabajo ya no está en el informe.'),
          ),
        ]),
      );
    }
    final puede = sePuedeCorregir(dia, estado.hoy);

    void camara({String? momento, Toma? reemplaza}) => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => PantallaCamara(
              diaId: dia.id,
              clave: punto.clave,
              momento: momento,
              reemplaza: reemplaza,
            ),
          ),
        );

    Future<void> corregirTitulo() async {
      final texto = await pedirTexto(
        context,
        titulo: '¿Qué se hizo?',
        pista: 'Por ejemplo: cambio de una manguera',
        inicial: punto.descripcion,
        maximo: 300,
        minimo: 3,
      );
      if (texto != null) await estado.describirTrabajo(dia, punto, texto);
    }

    final toca = punto.momentoQueFalta;
    final nombre = nombreDeMomento(toca)?.toLowerCase();

    return Scaffold(
      body: Column(children: [
        Cabecera(
          titulo: punto.descripcion,
          apoyo: detalleDePunto(punto),
          acciones: [
            if (punto.esAgregado && puede && !punto.aprobado)
              IconButton(
                tooltip: 'Corregir el trabajo',
                color: Colors.white,
                icon: const Icon(Icons.edit_outlined, size: 22),
                onPressed: corregirTitulo,
              ),
          ],
        ),
        const FranjaSync(),
        Expanded(
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            if (punto.tomas.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(32, 56, 32, 0),
                child: Text(
                  'Todavía no tiene fotos.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 15.5, color: Marca.textoSuave),
                ),
              ),
            for (final (i, toma) in punto.tomas.indexed)
              _TarjetaFoto(
                key: ValueKey(toma.id ?? 'oficina-${toma.adjuntoId}'),
                numero: i + 1,
                toma: toma,
                porEnviar: estado.fotos.any((f) => f.pendiente && f.id == toma.id),
                dia: dia.total > 1
                    ? estado.dias.where((d) => d.id == toma.diaId).firstOrNull?.numero
                    : null,
                alDescribir: !puede || !toma.sePuedeCambiar
                    ? null
                    : () async {
                        final texto = await pedirTexto(
                          context,
                          titulo: 'Descripción de la foto',
                          pista: 'Qué se ve o qué se hizo',
                          inicial: toma.descripcion ?? '',
                          maximo: maximoDescripcionFoto,
                        );
                        if (texto != null) await estado.describirFoto(dia, toma, texto);
                      },
                alRepetir:
                    !puede || !toma.sePuedeCambiar ? null : () => camara(reemplaza: toma),
              ),
          ]),
        ),
        if (puede)
          PieFijo(hijos: [
            if (punto.completo && !punto.esAgregado)
              OutlinedButton.icon(
                onPressed: camara,
                icon: const Icon(Icons.add_a_photo_outlined, size: 20),
                label: const Text('Agregar otra foto'),
              )
            else
              FilledButton.icon(
                onPressed: () => camara(momento: toca),
                icon: const Icon(Icons.photo_camera_outlined),
                label: Text(
                  nombre != null
                      ? 'Tomar la foto de $nombre'
                      : punto.fotos > 0
                          ? 'Agregar otra foto'
                          : 'Tomar foto',
                ),
              ),
          ]),
      ]),
    );
  }
}

class _TarjetaFoto extends StatelessWidget {
  const _TarjetaFoto({
    super.key,
    required this.numero,
    required this.toma,
    required this.porEnviar,
    required this.dia,
    required this.alDescribir,
    required this.alRepetir,
  });

  final int numero;
  final Toma toma;
  final bool porEnviar;

  /// Número del día en que se tomó, si el servicio dura varios.
  final int? dia;

  /// Vacíos si la foto la agregó la oficina o su día ya tiene el OK del analista.
  final VoidCallback? alDescribir;
  final VoidCallback? alRepetir;

  @override
  Widget build(BuildContext context) {
    final momento = nombreDeMomento(toma.momento);
    final texto = toma.descripcion;
    final cuando = toma.tomadaEn;
    final origen = [
      if (dia != null) 'Día $dia',
      toma.id == null ? 'La agregó la oficina' : (toma.por ?? 'Tomada por ti'),
      if (cuando != null) horaDe(cuando),
      if (toma.aprobada) 'con el OK',
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Semantics(
          button: true,
          label: 'Ver la foto $numero completa',
          child: GestureDetector(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => _FotoCompleta(toma: toma)),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: AspectRatio(
                aspectRatio: 4 / 3,
                child: ImagenDeToma(toma: toma, ancho: 1000),
              ),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Row(children: [
          if (momento != null) ...[Etiqueta.gris(momento), const SizedBox(width: 8)],
          if (porEnviar) ...[
            const Etiqueta.aviso('Por enviar', icono: Icons.cloud_upload_outlined),
            const SizedBox(width: 8),
          ],
          Expanded(
            child: Text(
              origen,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 13, color: Marca.textoTenue, fontFeatures: cifras),
            ),
          ),
        ]),
        const SizedBox(height: 6),
        Text(
          texto ?? 'Sin descripción',
          style: TextStyle(
            fontSize: 15.5,
            height: 1.4,
            color: texto == null ? Marca.textoTenue : Marca.texto,
          ),
        ),
        if (alDescribir != null || alRepetir != null)
          Wrap(children: [
            TextButton.icon(
              style: TextButton.styleFrom(padding: const EdgeInsets.only(right: 12)),
              onPressed: alDescribir,
              icon: const Icon(Icons.edit_outlined, size: 18),
              label: Text(texto == null ? 'Describir' : 'Corregir texto'),
            ),
            TextButton.icon(
              onPressed: alRepetir,
              icon: const Icon(Icons.replay_rounded, size: 18),
              label: const Text('Volver a tomar'),
            ),
          ])
        else
          const SizedBox(height: 8),
        Divider(height: 1, color: Marca.gris),
      ]),
    );
  }
}

class _FotoCompleta extends StatelessWidget {
  const _FotoCompleta({required this.toma});

  final Toma toma;

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        body: Column(children: [
          Cabecera(titulo: nombreDeMomento(toma.momento) ?? 'Foto', apoyo: toma.descripcion),
          Expanded(
            child: SizedBox.expand(
              child: InteractiveViewer(
                maxScale: 5,
                child: ImagenDeToma(toma: toma, ajuste: BoxFit.contain),
              ),
            ),
          ),
        ]),
      );
}

/// Imagen de una foto del informe: la del teléfono o, si es de un compañero, la del servidor.
class ImagenDeToma extends StatefulWidget {
  const ImagenDeToma({super.key, required this.toma, this.ancho, this.ajuste = BoxFit.cover});

  final Toma toma;

  /// Ancho al que se decodifica: una lista de fotos completas llenaría la memoria.
  final int? ancho;
  final BoxFit ajuste;

  @override
  State<ImagenDeToma> createState() => _ImagenDeTomaState();
}

class _ImagenDeTomaState extends State<ImagenDeToma> {
  File? _archivo;
  Uint8List? _bytes;
  bool _fallo = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_cargar()));
  }

  @override
  void didUpdateWidget(ImagenDeToma anterior) {
    super.didUpdateWidget(anterior);
    // Al enviarse, el archivo por subir pasa a ser la copia y cambia de nombre.
    if (_bytes == null && !(_archivo?.existsSync() ?? false)) unawaited(_cargar());
  }

  Future<void> _cargar() async {
    if (!mounted) return;
    final estado = Alcance.leer(context);
    final archivo = estado.archivoDe(widget.toma);
    if (archivo != null || widget.toma.adjuntoId == null) {
      setState(() {
        _archivo = archivo;
        _fallo = archivo == null;
      });
      return;
    }
    setState(() => _fallo = false);
    try {
      final bytes = await estado.traerFoto(widget.toma);
      if (mounted) setState(() => _bytes = bytes);
    } on Exception {
      if (mounted) setState(() => _fallo = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final archivo = _archivo;
    final bytes = _bytes;
    if (archivo != null) {
      return Image.file(
        archivo,
        fit: widget.ajuste,
        cacheWidth: widget.ancho,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => _sinImagen(),
      );
    }
    if (bytes != null) {
      return Image.memory(
        bytes,
        fit: widget.ajuste,
        cacheWidth: widget.ancho,
        errorBuilder: (_, _, _) => _sinImagen(),
      );
    }
    if (_fallo) return _sinImagen();
    return ColoredBox(
      color: Marca.gris,
      child: const Center(
        child: SizedBox.square(dimension: 24, child: CircularProgressIndicator(strokeWidth: 2.5)),
      ),
    );
  }

  Widget _sinImagen() => Container(
        color: Marca.gris,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(16),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.photo_outlined, size: 32, color: Marca.textoTenue),
          const SizedBox(height: 6),
          Text(
            'La foto no está en este teléfono',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 13.5, color: Marca.textoSuave),
          ),
          if (widget.toma.adjuntoId != null)
            TextButton(onPressed: _cargar, child: const Text('Traerla otra vez')),
        ]),
      );
}

/// Agregar un trabajo que la plantilla no pide: primero qué se hizo y enseguida sus fotos.
class PantallaAgregarTrabajo extends StatefulWidget {
  const PantallaAgregarTrabajo({super.key, required this.diaId});

  final int diaId;

  @override
  State<PantallaAgregarTrabajo> createState() => _PantallaAgregarTrabajoState();
}

class _PantallaAgregarTrabajoState extends State<PantallaAgregarTrabajo> {
  final _descripcion = TextEditingController();
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _descripcion.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final estado = Alcance.leer(context);
    final dia = estado.dia(widget.diaId);
    final error = dia == null
        ? 'Este servicio ya no está en tu lista.'
        : _descripcion.text.trim().length < 3
            ? 'Describe el trabajo.'
            : null;
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() => _guardando = true);
    final navegador = Navigator.of(context);
    final clave = await estado.agregarTrabajo(dia!, _descripcion.text);
    // Al volver de la cámara se queda en el trabajo, para sumar la foto de después.
    unawaited(navegador.pushReplacement(
      MaterialPageRoute<void>(builder: (_) => PantallaPunto(diaId: dia.id, clave: clave)),
    ));
    unawaited(navegador.push(
      MaterialPageRoute<void>(builder: (_) => PantallaCamara(diaId: dia.id, clave: clave)),
    ));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(children: [
          Cabecera(
            titulo: 'Agregar un trabajo',
            apoyo: Alcance.de(context).dia(widget.diaId)?.cliente,
          ),
          Expanded(
            child: ListView(padding: const EdgeInsets.all(16), children: [
              Campo(
                etiqueta: '¿Qué se hizo?',
                hijo: CampoTexto(
                  controlador: _descripcion,
                  pista: 'Por ejemplo: cambio de una manguera',
                  maximo: 300,
                  enfocar: true,
                  error: _error,
                  alCambiar: (_) => _error == null ? null : setState(() => _error = null),
                ),
              ),
              const Aviso.info(
                texto: 'Va al informe del servicio. Si es algo que hay que cobrar aparte, '
                    'infórmalo en Adicionales.',
              ),
            ]),
          ),
          PieFijo(hijos: [
            FilledButton.icon(
              onPressed: _guardando ? null : _guardar,
              icon: const Icon(Icons.photo_camera_outlined),
              label: const Text('Guardar y tomar la foto'),
            ),
          ]),
        ]),
      );
}

/// Pide un texto en una hoja sobre el teclado. Devuelve `null` si no se guardó.
Future<String?> pedirTexto(
  BuildContext context, {
  required String titulo,
  required String pista,
  required String inicial,
  required int maximo,
  int minimo = 0,
}) =>
    showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Marca.superficie,
      builder: (_) => _HojaTexto(
        titulo: titulo,
        pista: pista,
        inicial: inicial,
        maximo: maximo,
        minimo: minimo,
      ),
    );

class _HojaTexto extends StatefulWidget {
  const _HojaTexto({
    required this.titulo,
    required this.pista,
    required this.inicial,
    required this.maximo,
    required this.minimo,
  });

  final String titulo;
  final String pista;
  final String inicial;
  final int maximo;
  final int minimo;

  @override
  State<_HojaTexto> createState() => _HojaTextoState();
}

class _HojaTextoState extends State<_HojaTexto> {
  late final _texto = TextEditingController(text: widget.inicial);
  String? _error;

  @override
  void dispose() {
    _texto.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 14),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Campo(
                etiqueta: widget.titulo,
                hijo: CampoTexto(
                  controlador: _texto,
                  pista: widget.pista,
                  maximo: widget.maximo,
                  enfocar: true,
                  error: _error,
                  alCambiar: (_) => _error == null ? null : setState(() => _error = null),
                ),
              ),
              FilledButton(
                onPressed: () {
                  if (_texto.text.trim().length < widget.minimo) {
                    setState(() => _error = 'Escribe al menos ${widget.minimo} letras.');
                  } else {
                    Navigator.of(context).pop(_texto.text);
                  }
                },
                child: const Text('Guardar'),
              ),
            ]),
          ),
        ),
      );
}
