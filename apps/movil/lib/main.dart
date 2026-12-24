import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'datos/api.dart';
import 'datos/base_local.dart';
import 'estado.dart';
import 'pantallas/hoy.dart';
import 'pantallas/ingreso.dart';
import 'tema.dart';
import 'ui/comunes.dart';

/// Dirección de la API. Se fija al compilar:
/// `flutter build apk --dart-define=API_URL=https://ejemplo.pe/api`.
/// Sin definir apunta a la API local vista desde el emulador de Android.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3310/api');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('es');
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);

  final estado = EstadoApp(
    almacen: await BaseLocal.abrir(),
    api: ApiCampo(base: apiUrl, credenciales: _CredencialesSeguras()),
    ubicar: _ubicar,
  );
  runApp(AppCampo(estado: estado));
  unawaited(estado.abrir());
}

/// Tokens de la sesión en el almacenamiento cifrado de Android (Keystore).
class _CredencialesSeguras implements Credenciales {
  static const _almacen = FlutterSecureStorage();

  @override
  Future<String?> leer(String clave) => _almacen.read(key: clave);

  @override
  Future<void> guardar(String clave, String valor) => _almacen.write(key: clave, value: valor);

  @override
  Future<void> borrarTodo() => _almacen.deleteAll();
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

/// Decide cuándo sincronizar: al volver a la app, al recuperar la señal y cada dos minutos.
class _AppCampoState extends State<AppCampo> with WidgetsBindingObserver {
  StreamSubscription<List<ConnectivityResult>>? _red;
  Timer? _reloj;
  Brightness _brillo = Brightness.light;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.estado.addListener(_aplicarApariencia);
    _brillo = _brilloPedido();
    Marca.usar(_brillo);
    _red = Connectivity().onConnectivityChanged.listen((redes) {
      if (redes.any((r) => r != ConnectivityResult.none)) widget.estado.sincronizar();
    });
    _reloj = Timer.periodic(const Duration(minutes: 2), (_) => widget.estado.sincronizar());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.estado.removeListener(_aplicarApariencia);
    _red?.cancel();
    _reloj?.cancel();
    super.dispose();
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
    if (state == AppLifecycleState.resumed) widget.estado.sincronizar();
  }

  @override
  Widget build(BuildContext context) => Alcance(
        estado: widget.estado,
        child: MaterialApp(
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
