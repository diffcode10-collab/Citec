import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import '../logica/segundo_plano.dart';

/// Notificaciones del teléfono. No usan servicios externos: las arma la propia app con lo que
/// descarga.
abstract final class Notificaciones {
  static final _plugin = FlutterLocalNotificationsPlugin();

  static AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  static int? _diaDe(String? carga) => carga == null ? null : int.tryParse(carga);

  /// [alTocar] recibe el día de servicio de la notificación, o `null` si no lleva a uno.
  static Future<void> iniciar({void Function(int? diaId)? alTocar}) => _plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('ic_notificacion'),
        ),
        onDidReceiveNotificationResponse:
            alTocar == null ? null : (respuesta) => alTocar(_diaDe(respuesta.payload)),
      );

  /// Si la app se abrió tocando una notificación, el día al que llevaba.
  static Future<int?> diaDeArranque() async {
    final detalle = await _plugin.getNotificationAppLaunchDetails();
    if (detalle?.didNotificationLaunchApp != true) return null;
    return _diaDe(detalle!.notificationResponse?.payload);
  }

  /// Desde Android 13 el sistema pregunta una vez. Sin permiso, los avisos quedan solo en la app.
  static Future<void> pedirPermiso() async => _android?.requestNotificationsPermission();

  static Future<void> mostrar(Notificacion n) => _plugin.show(
        id: Object.hash(n.titulo, n.texto) & 0x7fffffff,
        title: n.titulo,
        body: n.texto,
        payload: n.diaId?.toString(),
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            'programacion',
            'Mi programación',
            channelDescription: 'Servicios nuevos, cambios de horario y lo de mañana.',
            importance: Importance.high,
            priority: Priority.high,
            styleInformation: BigTextStyleInformation(n.texto),
          ),
        ),
      );

  static Future<void> quitarTodas() => _plugin.cancelAll();
}
