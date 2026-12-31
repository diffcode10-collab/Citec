import 'package:workmanager/workmanager.dart';

import '../datos/api.dart';
import '../datos/base_local.dart';
import '../datos/copias_fotos.dart';
import '../logica/segundo_plano.dart';
import 'archivos.dart';
import 'conexion.dart';
import 'notificaciones.dart';

const _revisar = 'revisar-programacion';
const _enviar = 'enviar-pendientes';

/// Punto de entrada de Android con la app cerrada (corre en su propio isolate).
@pragma('vm:entry-point')
void alDespertar() => Workmanager().executeTask((tarea, _) async {
      final almacen = await BaseLocal.abrir(aparte: true);
      try {
        await Notificaciones.iniciar();
        return await tareaDeFondo(
          almacen: almacen,
          api: ApiCampo(base: apiUrl, credenciales: CredencialesSeguras()),
          notificar: Notificaciones.mostrar,
          copias: CopiasDeFotos(await carpetaDeFotos()),
        );
      } finally {
        await almacen.cerrar();
      }
    });

/// Trabajo de la app cuando no está abierta. Android decide el momento exacto: revisa la
/// programación cada 15 minutos como mínimo y más espaciado si el teléfono ahorra batería.
abstract final class Fondo {
  static Future<void> iniciar() => Workmanager().initialize(alDespertar);

  /// Con sesión iniciada. Sin exigir señal, para que el recordatorio de mañana salga igual.
  static Future<void> revisarCadaTanto() => Workmanager().registerPeriodicTask(
        _revisar,
        _revisar,
        frequency: const Duration(minutes: 15),
        // La primera vez la app está abierta: no hace falta revisar enseguida.
        initialDelay: const Duration(minutes: 15),
        existingWorkPolicy: ExistingPeriodicWorkPolicy.update,
      );

  /// Al salir de la app con algo por enviar: sale en cuanto haya señal.
  static Future<void> enviarCuandoHayaSenal() => Workmanager().registerOneOffTask(
        _enviar,
        _enviar,
        constraints: Constraints(networkType: NetworkType.connected),
        existingWorkPolicy: ExistingWorkPolicy.replace,
        backoffPolicy: BackoffPolicy.exponential,
        backoffPolicyDelay: const Duration(seconds: 30),
      );

  static Future<void> detener() => Workmanager().cancelAll();
}
