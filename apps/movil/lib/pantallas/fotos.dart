import 'dart:async';
import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../estado.dart';
import '../logica/proyeccion.dart';
import '../logica/sello.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';

/// Lista de fotos del servicio: lo que el formato de CITEC pide para la actividad, en su orden.
/// Las fotos solo se toman aquí, con la cámara de la app, para que lleven fecha, hora y GPS.
class PantallaFotos extends StatelessWidget {
  const PantallaFotos({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    if (dia == null) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Fotos del servicio')]));
    }
    final casilleros = dia.casilleros;
    final locales = estado.fotosDe(dia.servicioId);
    final siguiente = siguienteFoto(dia);

    void abrirCamara(Casillero casillero) => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => PantallaCamara(diaId: dia.id, clave: casillero.clave),
          ),
        );

    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Fotos del servicio', apoyo: resumenFotos(dia)),
        const FranjaSync(),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              for (final (i, casillero) in casilleros.indexed)
                _FilaCasillero(
                  numero: i + 1,
                  casillero: casillero,
                  locales: locales.where((f) => f.esDe(casillero)).toList(),
                  alTocar: casillero.esVideo
                      ? () => estado.marcarVideo(dia, casillero, grabado: !casillero.verificado)
                      : () => abrirCamara(casillero),
                ),
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 16, 16, 0),
                child: Aviso.info(
                  texto: 'Cada foto queda con fecha, hora y ubicación. Se guardan en el teléfono '
                      'y se envían solas cuando hay señal.',
                ),
              ),
            ],
          ),
        ),
        PieFijo(hijos: [
          FilledButton.icon(
            onPressed: siguiente == null ? null : () => abrirCamara(siguiente),
            icon: Icon(siguiente == null ? Icons.check_rounded : Icons.photo_camera_outlined),
            label: Text(siguiente == null ? 'Fotos completas' : 'Tomar la siguiente foto'),
          ),
        ]),
      ]),
    );
  }
}

class _FilaCasillero extends StatelessWidget {
  const _FilaCasillero({
    required this.numero,
    required this.casillero,
    required this.locales,
    required this.alTocar,
  });

  final int numero;
  final Casillero casillero;

  /// Fotos de este casillero que siguen en el teléfono.
  final List<FotoLocal> locales;
  final VoidCallback alTocar;

  String get _detalle {
    final c = casillero;
    if (c.esVideo) return 'Se graba aparte; aquí solo se marca';
    final porEnviar = locales.where((f) => f.pendiente).length;
    final cola = porEnviar == 0 ? '' : ' · ${porEnviar == 1 ? '1 por enviar' : '$porEnviar por enviar'}';
    if (c.esAntesDespues) {
      return 'Antes: ${c.tieneAntes ? 'lista' : 'falta'} · '
          'Después: ${c.tieneDespues ? 'lista' : 'falta'}$cola';
    }
    if (c.fotos == 0) return c.obligatorio ? 'Falta la foto' : 'Opcional';
    final minimo = c.fotosMinimas > 1 ? ' de ${c.fotosMinimas}' : '';
    return '${c.fotos}$minimo ${c.fotos == 1 && minimo.isEmpty ? 'foto' : 'fotos'}$cola';
  }

  @override
  Widget build(BuildContext context) {
    final c = casillero;
    final ultima = locales.where((f) => f.pendiente).lastOrNull;
    final Widget fin = c.esVideo
        ? Checkbox(value: c.verificado, onChanged: (_) => alTocar())
        : ultima != null
            ? ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.file(
                  File(ultima.ruta),
                  width: 44,
                  height: 44,
                  fit: BoxFit.cover,
                  cacheWidth: 132,
                  errorBuilder: (_, _, _) =>
                      Icon(Icons.photo_camera_outlined, color: Marca.azul),
                ),
              )
            : Icon(
                c.completo ? Icons.add_a_photo_outlined : Icons.photo_camera_outlined,
                color: c.completo ? Marca.bordeCampo : Marca.azul,
              );

    return Semantics(
      button: true,
      label: '$numero. ${c.descripcion}. $_detalle',
      excludeSemantics: true,
      child: Linea(
        inicio: _Numero(numero: numero, listo: c.completo, opcional: !c.obligatorio),
        titulo: c.descripcion,
        detalle: !c.obligatorio && !c.esVideo && c.fotos > 0 ? '$_detalle · opcional' : _detalle,
        fin: fin,
        alTocar: alTocar,
      ),
    );
  }
}

/// Número del casillero; en verde con check cuando ya está completo.
class _Numero extends StatelessWidget {
  const _Numero({required this.numero, required this.listo, required this.opcional});

  final int numero;
  final bool listo;
  final bool opcional;

  @override
  Widget build(BuildContext context) => Container(
        width: 36,
        height: 36,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: listo ? Marca.exitoSuave : (opcional ? Marca.gris : Marca.azulSuave),
        ),
        child: listo
            ? Icon(Icons.check_rounded, size: 20, color: Marca.exito)
            : Text(
                '$numero',
                style: TextStyle(
                  fontSize: 14.5,
                  fontWeight: FontWeight.w600,
                  color: opcional ? Marca.textoSuave : Marca.azul,
                  fontFeatures: cifras,
                ),
              ),
      );
}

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

/// Cámara de la app para un casillero. Muestra el sello que se grabará en la foto (fecha, hora,
/// GPS) y la distancia a la instalación. Después de cada foto pasa al siguiente casillero.
///
/// Con [PantallaCamara.suelta] toma una sola foto que no es de la lista (el comprobante de un
/// gasto o el sustento de un adicional) y la devuelve al cerrar, sin registrarla.
class PantallaCamara extends StatefulWidget {
  const PantallaCamara({super.key, required this.diaId, required String this.clave})
      : titulo = null;

  const PantallaCamara.suelta({super.key, required this.diaId, required String this.titulo})
      : clave = null;

  final int diaId;
  final String? clave;
  final String? titulo;

  @override
  State<PantallaCamara> createState() => _PantallaCamaraState();
}

class _PantallaCamaraState extends State<PantallaCamara> with WidgetsBindingObserver {
  CameraController? _camara;
  String? _error;
  bool _guardando = false;
  bool _guardada = false;

  late String? _clave = widget.clave;
  String? _momento;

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
      // El líder se mueve por la instalación: la posición se refresca sola.
      if (++_segundos % 20 == 0) _ubicar();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _reloj?.cancel();
    _camara?.dispose();
    super.dispose();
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

  Future<void> _tomar(DiaServicio dia, Casillero? casillero, String? momento) async {
    final camara = _camara;
    if (camara == null || _guardando) return;
    final estado = Alcance.leer(context);
    final navegador = Navigator.of(context);
    setState(() => _guardando = true);
    try {
      final toma = await camara.takePicture();
      final cuando = DateTime.now();
      final posicion = _posicion;
      final cruda = await toma.readAsBytes();
      Uint8List sellada;
      try {
        sellada = await compute(sellarFoto, (
          bytes: cruda,
          lineas: lineasDeSello(
            momento: cuando,
            acta: dia.codigoActa,
            latitud: posicion?.latitud,
            longitud: posicion?.longitud,
            precision: posicion?.precision,
          ),
        ));
      } on Object {
        // Sin sello antes que sin foto: los datos viajan igual junto a la imagen.
        sellada = cruda;
      }
      final carpeta = Directory(p.join((await getApplicationDocumentsDirectory()).path, 'fotos'));
      await carpeta.create(recursive: true);
      final ruta = p.join(carpeta.path, '${cuando.microsecondsSinceEpoch}.jpg');
      await File(ruta).writeAsBytes(sellada, flush: true);
      try {
        await File(toma.path).delete();
      } on FileSystemException {
        // El temporal de la cámara lo limpia Android.
      }
      if (casillero == null) {
        navegador.pop<FotoTomada>((
          ruta: ruta,
          bytes: sellada.length,
          tomadaEn: cuando,
          latitud: posicion?.latitud,
          longitud: posicion?.longitud,
        ));
        return;
      }
      await estado.registrarFoto(
        dia,
        casillero,
        ruta: ruta,
        bytes: sellada.length,
        tomadaEn: cuando,
        momento: momento,
        posicion: posicion,
      );
      unawaited(HapticFeedback.mediumImpact());
      if (!mounted) return;
      final actual = estado.dia(dia.id);
      final siguiente = actual == null ? null : siguienteFoto(actual, desde: casillero.clave);
      if (siguiente == null) {
        Navigator.of(context).pop();
        return;
      }
      setState(() {
        _clave = siguiente.clave;
        _momento = null;
        _guardada = true;
      });
      Timer(const Duration(milliseconds: 1400), () {
        if (mounted) setState(() => _guardada = false);
      });
    } on Object {
      if (mounted) avisar(context, 'No se pudo guardar la foto. Inténtalo otra vez.');
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(widget.diaId);
    final casilleros = dia?.casilleros ?? const <Casillero>[];
    final suelta = widget.titulo != null;
    final indice = casilleros.indexWhere((c) => c.clave == _clave);
    if (dia == null || (!suelta && indice < 0)) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Fotos del servicio')]));
    }
    final casillero = suelta ? null : casilleros[indice];
    final momento =
        casillero != null && casillero.esAntesDespues ? (_momento ?? casillero.momentoQueFalta) : null;
    final camara = _camara;

    final String apoyo = switch (momento) {
      Momento.antes => 'Foto de antes',
      Momento.despues => 'Foto de después',
      _ => casillero == null
          ? dia.cliente
          : casillero.obligatorio
              ? 'Foto obligatoria'
              : 'Foto opcional',
    };

    final posicion = _posicion;
    final distancia = posicion != null && dia.latitud != null && dia.longitud != null
        ? distanciaMetros(posicion.latitud, posicion.longitud, dia.latitud!, dia.longitud!)
        : null;
    String dos(int n) => n.toString().padLeft(2, '0');
    final sello = [
      '${dos(_ahora.day)}/${dos(_ahora.month)}/${_ahora.year}  '
          '${dos(_ahora.hour)}:${dos(_ahora.minute)}:${dos(_ahora.second)}',
      posicion == null
          ? 'Buscando ubicación…'
          : '${posicion.latitud.toStringAsFixed(4)}, ${posicion.longitud.toStringAsFixed(4)}'
              '${posicion.precision == null ? '' : ' · ±${posicion.precision!.round()} m'}',
    ];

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
                            casillero == null
                                ? apoyo
                                : '$apoyo · ${indice + 1} de ${casilleros.length}',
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
                    if (casillero != null && casillero.esAntesDespues) ...[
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
                        selected: {momento!},
                        onSelectionChanged: (s) => setState(() => _momento = s.first),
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
                                : () => _tomar(dia, casillero, momento),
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
