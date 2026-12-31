import 'dart:async';
import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;

import '../estado.dart';
import '../logica/proyeccion.dart';
import '../logica/sello.dart';
import '../modelos.dart';
import '../tema.dart';
import '../servicios/archivos.dart';
import '../ui/campo_texto.dart';
import '../ui/comunes.dart';

/// Para los formularios que llevan una foto propia (comprobante, sustento): la toma con la cámara de
/// la app y borra el archivo si al final no se usa.
mixin FotoDeFormulario<T extends StatefulWidget> on State<T> {
  FotoTomada? foto;

  /// La foto ya quedó registrada: no se borra al salir.
  bool fotoUsada = false;

  Future<void> fotografiar(int diaId, String titulo) async {
    // Sin foco, el teclado no vuelve a abrirse al regresar de la cámara.
    FocusManager.instance.primaryFocus?.unfocus();
    final nueva = await Navigator.of(context).push<FotoTomada>(
      MaterialPageRoute(builder: (_) => PantallaCamara.suelta(diaId: diaId, titulo: titulo)),
    );
    if (nueva == null || !mounted) return;
    await _soltar();
    setState(() => foto = nueva);
  }

  Future<void> _soltar() async {
    final anterior = foto;
    foto = null;
    if (anterior == null) return;
    try {
      await File(anterior.ruta).delete();
    } on FileSystemException {
      // Ya no estaba.
    }
  }

  @override
  void dispose() {
    if (!fotoUsada) unawaited(_soltar());
    super.dispose();
  }
}

/// Botón para tomar la foto de un formulario, o su miniatura si ya se tomó.
class CampoFoto extends StatelessWidget {
  const CampoFoto({
    super.key,
    required this.etiqueta,
    required this.ayuda,
    required this.boton,
    required this.foto,
    required this.alFotografiar,
  });

  final String etiqueta;
  final String ayuda;
  final String boton;
  final FotoTomada? foto;
  final VoidCallback alFotografiar;

  @override
  Widget build(BuildContext context) => Campo(
        etiqueta: etiqueta,
        ayuda: ayuda,
        hijo: foto == null
            ? OutlinedButton.icon(
                onPressed: alFotografiar,
                icon: const Icon(Icons.photo_camera_outlined, size: 20),
                label: Text(boton),
              )
            : Row(children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.file(
                    File(foto!.ruta),
                    width: 64,
                    height: 64,
                    fit: BoxFit.cover,
                    cacheWidth: 192,
                  ),
                ),
                const SizedBox(width: 12),
                const Expanded(child: Text('Foto lista', style: TextStyle(fontSize: 15.5))),
                TextButton(onPressed: alFotografiar, child: const Text('Cambiar')),
              ]),
      );
}

/// Cámara de la app para un punto del informe. Muestra el sello que se grabará en la foto (fecha,
/// hora, GPS e instalación) y la distancia al lugar. Cada foto se revisa antes de guardarla: ahí se
/// describe o se vuelve a tomar.
///
/// Con [PantallaCamara.suelta] toma una sola foto que no es del informe (el comprobante de un
/// gasto o el sustento de un adicional) y la devuelve al cerrar, sin registrarla.
class PantallaCamara extends StatefulWidget {
  const PantallaCamara({
    super.key,
    required this.diaId,
    required String this.clave,
    this.seguir = false,
    this.momento,
    this.reemplaza,
  }) : titulo = null;

  const PantallaCamara.suelta({super.key, required this.diaId, required String this.titulo})
      : clave = null,
        seguir = false,
        momento = null,
        reemplaza = null;

  final int diaId;
  final String? clave;
  final String? titulo;

  /// Después de cada foto pasa a la siguiente que falta, en vez de volver.
  final bool seguir;

  /// Si la foto es de antes o de después, cuando ya se sabe al abrir la cámara.
  final String? momento;

  /// Foto que se vuelve a tomar: la nueva ocupa su lugar y hereda su texto.
  final Toma? reemplaza;

  @override
  State<PantallaCamara> createState() => _PantallaCamaraState();
}

class _PantallaCamaraState extends State<PantallaCamara> with WidgetsBindingObserver {
  CameraController? _camara;
  String? _error;
  bool _guardando = false;
  bool _guardada = false;

  late String? _clave = widget.clave;
  late String? _momento = widget.momento ?? widget.reemplaza?.momento;

  /// Foto recién tomada, a la espera de que se acepte o se repita.
  FotoTomada? _porRevisar;

  /// Se ve movida o desenfocada: se avisa, pero la persona decide.
  bool _borrosa = false;
  late final _descripcion = TextEditingController(text: widget.reemplaza?.descripcion);

  Posicion? _posicion;
  DateTime _ahora = DateTime.now();
  Timer? _reloj;
  int _segundos = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _abrir();
    WidgetsBinding.instance.addPostFrameCallback((_) => _ubicar());
    _reloj = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() => _ahora = DateTime.now());
      // La persona se mueve por la instalación: la posición se refresca sola.
      if (++_segundos % 20 == 0) _ubicar();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _reloj?.cancel();
    _camara?.dispose();
    _descripcion.dispose();
    unawaited(_soltarFoto());
    super.dispose();
  }

  /// Borra la foto que se está revisando y no se aceptó.
  Future<void> _soltarFoto() async {
    final foto = _porRevisar;
    _porRevisar = null;
    if (foto == null) return;
    try {
      await File(foto.ruta).delete();
    } on FileSystemException {
      // Ya no estaba.
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Android le quita la cámara a la app en segundo plano: se suelta y se vuelve a abrir.
    if (state == AppLifecycleState.inactive || state == AppLifecycleState.paused) {
      final camara = _camara;
      _camara = null;
      camara?.dispose();
    } else if (state == AppLifecycleState.resumed && _camara == null) {
      _abrir();
    }
  }

  Future<void> _abrir() async {
    try {
      final camaras = await availableCameras();
      if (camaras.isEmpty) throw CameraException('SinCamara', 'El teléfono no tiene cámara.');
      final trasera = camaras
              .where((c) => c.lensDirection == CameraLensDirection.back)
              .firstOrNull ??
          camaras.first;
      final camara = CameraController(trasera, ResolutionPreset.veryHigh, enableAudio: false);
      await camara.initialize();
      await camara.lockCaptureOrientation(DeviceOrientation.portraitUp);
      if (!mounted) {
        await camara.dispose();
        return;
      }
      setState(() {
        _camara = camara;
        _error = null;
      });
    } on CameraException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.code.contains('AccessDenied')
            ? 'La app necesita permiso para usar la cámara. Actívalo en los ajustes del teléfono.'
            : 'No se pudo abrir la cámara. Cierra otras apps que la usen e inténtalo otra vez.';
      });
    }
  }

  Future<void> _ubicar() async {
    final posicion = await Alcance.leer(context).ubicar();
    if (mounted && posicion != null) setState(() => _posicion = posicion);
  }

  Future<void> _tomar(DiaServicio dia) async {
    final camara = _camara;
    if (camara == null || _guardando) return;
    setState(() => _guardando = true);
    try {
      final toma = await camara.takePicture();
      final cuando = DateTime.now();
      final posicion = _posicion;
      final cruda = await toma.readAsBytes();
      FotoSellada sellada;
      try {
        sellada = await compute(sellarFoto, (
          bytes: cruda,
          lineas: lineasDeSello(
            momento: cuando,
            instalacion: dia.cliente,
            numero: dia.numeroInstalacion,
            latitud: posicion?.latitud,
            longitud: posicion?.longitud,
            precision: posicion?.precision,
          ),
        ));
      } on Object {
        // Sin sello antes que sin foto: los datos viajan igual junto a la imagen.
        sellada = (bytes: cruda, borrosa: false);
      }
      final carpeta = await Directory(await carpetaDeFotos()).create(recursive: true);
      final ruta = p.join(carpeta.path, '${cuando.microsecondsSinceEpoch}.jpg');
      await File(ruta).writeAsBytes(sellada.bytes, flush: true);
      try {
        await File(toma.path).delete();
      } on FileSystemException {
        // El temporal de la cámara lo limpia Android.
      }
      unawaited(HapticFeedback.mediumImpact());
      _borrosa = sellada.borrosa;
      _porRevisar = (
        ruta: ruta,
        bytes: sellada.bytes.length,
        tomadaEn: cuando,
        latitud: posicion?.latitud,
        longitud: posicion?.longitud,
      );
      if (!mounted) await _soltarFoto();
    } on Object {
      if (mounted) avisar(context, 'No se pudo guardar la foto. Inténtalo otra vez.');
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  /// La foto revisada se queda: en el informe o, si es suelta, en manos del formulario.
  Future<void> _aceptar(DiaServicio dia, Casillero? punto, String? momento) async {
    final foto = _porRevisar;
    if (foto == null || _guardando) return;
    if (punto == null) {
      _porRevisar = null;
      Navigator.of(context).pop<FotoTomada>(foto);
      return;
    }
    final estado = Alcance.leer(context);
    setState(() => _guardando = true);
    try {
      await estado.registrarFoto(
        dia,
        punto,
        foto,
        momento: momento,
        descripcion: _descripcion.text,
        reemplazaA: widget.reemplaza?.id,
      );
    } on Object {
      if (!mounted) return;
      setState(() => _guardando = false);
      avisar(context, 'No se pudo guardar la foto. Inténtalo otra vez.');
      return;
    }
    _porRevisar = null;
    if (!mounted) return;
    final actual = estado.dia(dia.id);
    final siguiente =
        !widget.seguir || actual == null ? null : siguienteFoto(actual, desde: punto.clave);
    if (siguiente == null) {
      Navigator.of(context).pop();
      return;
    }
    _descripcion.clear();
    setState(() {
      _guardando = false;
      _clave = siguiente.clave;
      _momento = null;
      _guardada = true;
    });
    Timer(const Duration(milliseconds: 1400), () {
      if (mounted) setState(() => _guardada = false);
    });
  }

  void _repetir() => setState(() => unawaited(_soltarFoto()));

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(widget.diaId);
    final casilleros = dia?.informe ?? const <Casillero>[];
    final suelta = widget.titulo != null;
    final indice = casilleros.indexWhere((c) => c.clave == _clave);
    if (dia == null || (!suelta && indice < 0)) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Trabajos realizados')]));
    }
    final casillero = suelta ? null : casilleros[indice];
    final momento = casillero != null && casillero.llevaMomento
        ? (_momento ?? casillero.momentoQueFalta)
        : null;
    final porRevisar = _porRevisar;
    if (porRevisar != null) {
      return PopScope(
        canPop: false,
        onPopInvokedWithResult: (salio, _) => salio ? null : _repetir(),
        child: RevisionDeFoto(
          foto: porRevisar,
          titulo: casillero?.descripcion ?? widget.titulo!,
          momento: momento,
          descripcion: suelta ? null : _descripcion,
          borrosa: _borrosa,
          ocupada: _guardando,
          alRepetir: _repetir,
          alAceptar: () => unawaited(_aceptar(dia, casillero, momento)),
        ),
      );
    }
    final camara = _camara;

    final String apoyo = switch (momento) {
      Momento.antes => 'Foto de antes',
      Momento.despues => 'Foto de después',
      _ => casillero == null
          ? dia.cliente
          : casillero.esAgregado
              ? 'Trabajo agregado'
              : casillero.obligatorio
                  ? 'Foto obligatoria'
                  : 'Foto opcional',
    };

    final posicion = _posicion;
    final distancia = posicion != null && dia.latitud != null && dia.longitud != null
        ? distanciaMetros(posicion.latitud, posicion.longitud, dia.latitud!, dia.longitud!)
        : null;
    final [fecha, lugar, instalacion] = lineasDeSello(
      momento: _ahora,
      instalacion: dia.cliente,
      numero: dia.numeroInstalacion,
      latitud: posicion?.latitud,
      longitud: posicion?.longitud,
      precision: posicion?.precision,
    );
    final sello = [fecha, posicion == null ? 'Buscando ubicación…' : lugar, instalacion];

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(fit: StackFit.expand, children: [
          if (camara != null && camara.value.isInitialized)
            ClipRect(
              child: FittedBox(
                fit: BoxFit.cover,
                child: SizedBox(
                  // El tamaño de la vista previa viene apaisado; la pantalla está en vertical.
                  width: camara.value.previewSize?.height ?? 1080,
                  height: camara.value.previewSize?.width ?? 1920,
                  child: CameraPreview(camara),
                ),
              ),
            )
          else
            Center(
              child: _error == null
                  ? const CircularProgressIndicator(color: Colors.white)
                  : Padding(
                      padding: const EdgeInsets.all(32),
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.no_photography_outlined, size: 44, color: Colors.white),
                        const SizedBox(height: 14),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 16, height: 1.4, color: Colors.white),
                        ),
                        const SizedBox(height: 18),
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Colors.white70),
                          ),
                          onPressed: _abrir,
                          child: const Text('Reintentar'),
                        ),
                      ]),
                    ),
            ),

          // Arriba: qué foto es.
          Align(
            alignment: Alignment.topCenter,
            child: Container(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0xCC000000), Color(0x00000000)],
                ),
              ),
              child: SafeArea(
                bottom: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(4, 6, 16, 28),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    IconButton(
                      tooltip: 'Volver',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(
                            casillero == null
                                ? widget.titulo!
                                : casillero.esAgregado
                                    ? casillero.descripcion
                                    : '${indice + 1}. ${casillero.descripcion}',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontFamily: 'Poppins',
                              fontSize: 17,
                              fontWeight: FontWeight.w600,
                              height: 1.25,
                              color: Colors.white,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            casillero == null || casillero.esAgregado
                                ? apoyo
                                : '$apoyo · ${indice + 1} de ${dia.casilleros.length}',
                            style: const TextStyle(
                              fontSize: 14,
                              color: Colors.white,
                              fontFeatures: cifras,
                            ),
                          ),
                        ]),
                      ),
                    ),
                  ]),
                ),
              ),
            ),
          ),

          // Abajo: el sello que llevará la foto y el disparador.
          Align(
            alignment: Alignment.bottomCenter,
            child: Container(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.bottomCenter,
                  end: Alignment.topCenter,
                  colors: [Color(0xE6000000), Color(0x00000000)],
                ),
              ),
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 40, 16, 18),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          for (final linea in sello)
                            Text(
                              linea,
                              style: const TextStyle(
                                fontSize: 14,
                                height: 1.45,
                                color: Colors.white,
                                fontFeatures: cifras,
                              ),
                            ),
                        ]),
                      ),
                      if (distancia != null && casillero != null)
                        Etiqueta(
                          texto: textoDistancia(distancia),
                          icono: Icons.place_outlined,
                          fondo: distancia <= 150 ? Marca.exitoSuave : Marca.ambarSuave,
                          color: distancia <= 150 ? Marca.exito : Marca.ambarTexto,
                        ),
                    ]),
                    const SizedBox(height: 16),
                    if (casillero != null && casillero.llevaMomento) ...[
                      SegmentedButton<String>(
                        showSelectedIcon: false,
                        style: SegmentedButton.styleFrom(
                          backgroundColor: Colors.black45,
                          foregroundColor: Colors.white,
                          selectedBackgroundColor: Colors.white,
                          selectedForegroundColor: Paleta.clara.azulNoche,
                          side: const BorderSide(color: Colors.white70),
                        ),
                        segments: const [
                          ButtonSegment(value: Momento.antes, label: Text('Antes')),
                          ButtonSegment(value: Momento.despues, label: Text('Después')),
                        ],
                        // En un trabajo agregado se puede dejar sin marcar.
                        emptySelectionAllowed: casillero.esAgregado,
                        selected: {?momento},
                        onSelectionChanged: (s) => setState(() => _momento = s.firstOrNull),
                      ),
                      const SizedBox(height: 16),
                    ],
                    SizedBox(
                      height: 84,
                      child: Stack(alignment: Alignment.center, children: [
                        if (_guardada)
                          Align(
                            alignment: Alignment.centerLeft,
                            child: Etiqueta(
                              texto: 'Guardada',
                              icono: Icons.check_rounded,
                              fondo: Marca.exitoSuave,
                              color: Marca.exito,
                            ),
                          ),
                        Semantics(
                          button: true,
                          label: 'Tomar la foto',
                          child: GestureDetector(
                            onTap: camara == null || _guardando
                                ? null
                                : () => _tomar(dia),
                            child: Container(
                              width: 78,
                              height: 78,
                              padding: const EdgeInsets.all(5),
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                border: Border.all(color: Colors.white, width: 4),
                              ),
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: camara == null ? Colors.white38 : Colors.white,
                                ),
                                child: _guardando
                                    ? Padding(
                                        padding: EdgeInsets.all(18),
                                        child: CircularProgressIndicator(
                                          strokeWidth: 3,
                                          color: Paleta.clara.azul,
                                        ),
                                      )
                                    : null,
                              ),
                            ),
                          ),
                        ),
                      ]),
                    ),
                  ]),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

/// La foto recién tomada, antes de guardarla: se describe lo que muestra o se vuelve a tomar.
class RevisionDeFoto extends StatelessWidget {
  const RevisionDeFoto({
    super.key,
    required this.foto,
    required this.titulo,
    required this.momento,
    required this.descripcion,
    required this.borrosa,
    required this.ocupada,
    required this.alRepetir,
    required this.alAceptar,
  });

  final FotoTomada foto;
  final String titulo;
  final String? momento;

  /// Vacío si la foto no se describe (comprobantes y sustentos).
  final TextEditingController? descripcion;
  final bool borrosa;
  final bool ocupada;
  final VoidCallback alRepetir;
  final VoidCallback alAceptar;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(children: [
          Cabecera(titulo: titulo, apoyo: nombreDeMomento(momento) ?? 'Revisa la foto'),
          Expanded(
            child: ColoredBox(
              color: Colors.black,
              child: SizedBox.expand(
                child: InteractiveViewer(
                  maxScale: 5,
                  child: Image.file(
                    File(foto.ruta),
                    fit: BoxFit.contain,
                    semanticLabel: 'Foto recién tomada',
                    errorBuilder: (_, _, _) =>
                        const Icon(Icons.photo_outlined, size: 48, color: Colors.white54),
                  ),
                ),
              ),
            ),
          ),
          if (borrosa)
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: Aviso(
                titulo: 'La foto se ve borrosa.',
                texto: 'Repítela con el teléfono quieto. Si se entiende, guárdala igual.',
              ),
            ),
          if (descripcion != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: Campo(
                etiqueta: 'Descripción',
                hijo: CampoTexto(
                  controlador: descripcion!,
                  pista: 'Qué se ve o qué se hizo',
                  maximo: maximoDescripcionFoto,
                  lineas: 1,
                  lineasMaximas: 3,
                ),
              ),
            ),
          PieFijo(hijos: [
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: ocupada ? null : alRepetir,
                  icon: const Icon(Icons.replay_rounded, size: 20),
                  label: const Text('Repetir'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  onPressed: ocupada ? null : alAceptar,
                  child: Text(descripcion == null ? 'Usar foto' : 'Guardar'),
                ),
              ),
            ]),
          ]),
        ]),
      );
}
