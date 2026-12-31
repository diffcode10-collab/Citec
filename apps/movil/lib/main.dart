import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'datos/api.dart';
import 'datos/base_local.dart';
import 'datos/copias_fotos.dart';
import 'estado.dart';
import 'pantallas/detalle.dart';
import 'pantallas/hoy.dart';
import 'pantallas/ingreso.dart';
import 'servicios/archivos.dart';
import 'servicios/conexion.dart';
import 'servicios/fondo.dart';
import 'servicios/notificaciones.dart';
import 'tema.dart';
import 'ui/comunes.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('es');
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);

  final estado = EstadoApp(
    almacen: await BaseLocal.abrir(),
    api: ApiCampo(base: apiUrl, credenciales: CredencialesSeguras()),
    ubicar: _ubicar,
    copias: CopiasDeFotos(await carpetaDeFotos()),
  );
  await estado.ponerEnUso(true);
  await Fondo.iniciar();
  runApp(AppCampo(estado: estado));
  unawaited(estado.abrir());
}

/// Posición del teléfono para acompañar la acción. Es un dato de apoyo: si no hay permiso o el
/// GPS tarda, la acción se registra sin él.
Future<Posicion?> _ubicar() async {
  if (!await Geolocator.isLocationServiceEnabled()) return null;
  var permiso = await Geolocator.checkPermission();
  if (permiso == LocationPermission.denied) permiso = await Geolocator.requestPermission();
  if (permiso == LocationPermission.denied || permiso == LocationPermission.deniedForever) {
    return null;
  }
  try {
    final p = await Geolocator.getCurrentPosition(
      // Con el GPS del teléfono, sin los servicios de Google: así Android no interrumpe cada
      // acción con su diálogo de «precisión de la ubicación».
      locationSettings: AndroidSettings(
        accuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 6),
        forceLocationManager: true,
      ),
    );
    return (latitud: p.latitude, longitud: p.longitude, precision: p.accuracy);
  } on Object {
    final ultima = await Geolocator.getLastKnownPosition();
    return ultima == null
        ? null
        : (latitud: ultima.latitude, longitud: ultima.longitude, precision: ultima.accuracy);
  }
}

class AppCampo extends StatefulWidget {
  const AppCampo({super.key, required this.estado});

  final EstadoApp estado;

  @override
  State<AppCampo> createState() => _AppCampoState();
}

/// Decide cuándo sincronizar: al volver a la app, al recuperar la señal y cada dos minutos (cada
/// medio minuto si se espera el OK del informe).
class _AppCampoState extends State<AppCampo> with WidgetsBindingObserver {
  StreamSubscription<List<ConnectivityResult>>? _red;
  Timer? _reloj;
  Brightness _brillo = Brightness.light;
  final _navegador = GlobalKey<NavigatorState>();
  Fase? _fase;

  /// Día al que lleva la notificación que se tocó, mientras la app termina de abrir.
  int? _diaPedido;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.estado.addListener(_aplicarApariencia);
    widget.estado.addListener(_seguirSesion);
    unawaited(_prepararNotificaciones());
    _brillo = _brilloPedido();
    Marca.usar(_brillo);
    _red = Connectivity().onConnectivityChanged.listen((redes) {
      if (redes.any((r) => r != ConnectivityResult.none)) widget.estado.sincronizar();
    });
    _reloj = Timer.periodic(const Duration(seconds: 30), (reloj) {
      if (reloj.tick % 4 == 0 || widget.estado.esperandoOk) widget.estado.sincronizar();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.estado.removeListener(_aplicarApariencia);
    widget.estado.removeListener(_seguirSesion);
    _red?.cancel();
    _reloj?.cancel();
    super.dispose();
  }

  Future<void> _alSalir() async {
    await widget.estado.ponerEnUso(false);
    if (widget.estado.porEnviar > 0) await Fondo.enviarCuandoHayaSenal();
  }

  Future<void> _prepararNotificaciones() async {
    await Notificaciones.iniciar(alTocar: _abrirDia);
    _abrirDia(await Notificaciones.diaDeArranque());
  }

  void _abrirDia(int? diaId) {
    if (diaId == null) return;
    _diaPedido = diaId;
    _irAlDiaPedido();
  }

  void _irAlDiaPedido() {
    final diaId = _diaPedido;
    final navegador = _navegador.currentState;
    if (diaId == null || navegador == null || widget.estado.fase != Fase.lista) return;
    _diaPedido = null;
    navegador
      ..popUntil((ruta) => ruta.isFirst)
      ..push(MaterialPageRoute<void>(builder: (_) => PantallaDetalle(diaId: diaId)));
  }

  /// La revisión con la app cerrada vive lo que dura la sesión.
  void _seguirSesion() {
    final fase = widget.estado.fase;
    if (fase == _fase) return;
    _fase = fase;
    if (fase == Fase.lista) {
      unawaited(Fondo.revisarCadaTanto());
      // Con la lista ya dibujada: así el permiso se pide sobre la app y no sobre una pantalla vacía.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _irAlDiaPedido();
        unawaited(Notificaciones.pedirPermiso());
      });
    } else if (fase == Fase.sinSesion) {
      unawaited(Fondo.detener());
      unawaited(Notificaciones.quitarTodas());
    }
  }

  Brightness _brilloPedido() => switch (widget.estado.apariencia) {
        'CLARO' => Brightness.light,
        'OSCURO' => Brightness.dark,
        _ => WidgetsBinding.instance.platformDispatcher.platformBrightness,
      };

  /// Cambia de paleta y vuelve a dibujar todo: los colores se leen de [Marca], así que también
  /// se redibujan las partes de la pantalla que no dependen del tema.
  void _aplicarApariencia() {
    final brillo = _brilloPedido();
    if (brillo == _brillo || !mounted) return;
    setState(() {
      _brillo = brillo;
      Marca.usar(brillo);
    });
    void redibujar(Element e) {
      e.markNeedsBuild();
      e.visitChildren(redibujar);
    }

    context.visitChildElements(redibujar);
  }

  @override
  void didChangePlatformBrightness() => _aplicarApariencia();

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        unawaited(widget.estado.ponerEnUso(true));
        unawaited(widget.estado.sincronizar());
      case AppLifecycleState.paused:
        unawaited(_alSalir());
      default:
    }
  }

  @override
  Widget build(BuildContext context) => Alcance(
        estado: widget.estado,
        child: MaterialApp(
          navigatorKey: _navegador,
          title: 'CITEC Campo',
          debugShowCheckedModeBanner: false,
          theme: temaCitec(_brillo),
          locale: const Locale('es', 'PE'),
          supportedLocales: const [Locale('es', 'PE'), Locale('es')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: const _Raiz(),
        ),
      );
}

class _Raiz extends StatelessWidget {
  const _Raiz();

  @override
  Widget build(BuildContext context) => switch (Alcance.de(context).fase) {
        Fase.cargando => Scaffold(
            backgroundColor: Marca.superficie,
            body: Center(child: CircularProgressIndicator()),
          ),
        Fase.sinSesion => const PantallaIngreso(),
        Fase.cambiarClave => const PantallaCambioClave(),
        Fase.lista => const PantallaInicio(),
      };
}
