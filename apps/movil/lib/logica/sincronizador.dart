import '../datos/almacen.dart';
import '../datos/api.dart';
import '../modelos.dart';
import 'proyeccion.dart';

/// Cómo terminó un intento de sincronizar.
enum ResultadoSync {
  /// Se envió todo lo pendiente y se descargó lo programado.
  completo,

  /// No hay señal o el servidor no respondió: lo pendiente sigue en el teléfono.
  sinConexion,

  /// La sesión venció: hay que ingresar otra vez (lo pendiente no se pierde).
  sesionVencida,

  /// El servidor respondió con un error inesperado.
  error,
}

/// Claves de los datos sueltos que guarda el [Almacen].
abstract final class Dato {
  static const sincronizadoEn = 'sincronizadoEn';
  static const hoy = 'hoy';
  static const conceptosGasto = 'conceptosGasto';
  static const persona = 'persona';
}

/// Sincroniza el teléfono con el servidor: primero sube la cola, después baja lo programado.
///
/// El orden importa (no se cierra un día que no se inició), así que la cola se envía en el orden
/// en que el líder hizo las cosas y se detiene ante el primer fallo temporal.
class Sincronizador {
  Sincronizador({required this.almacen, required this.api, DateTime Function()? ahora})
      : _ahora = ahora ?? DateTime.now;

  final Almacen almacen;
  final ApiCampo api;
  final DateTime Function() _ahora;

  static const _porEnvio = 50;

  Future<ResultadoSync> sincronizar() async {
    try {
      await _subir();
      await _bajar();
      return ResultadoSync.completo;
    } on SinConexion {
      return ResultadoSync.sinConexion;
    } on SesionVencida {
      return ResultadoSync.sesionVencida;
    } on ErrorApi {
      return ResultadoSync.error;
    }
  }

  Future<void> _subir() async {
    while (true) {
      final pendientes = (await almacen.operaciones()).where((o) => o.pendiente).toList();
      if (pendientes.isEmpty) return;
      final lote = pendientes.take(_porEnvio).toList();
      final resultados = await api.enviarOperaciones(lote);
      final porId = {for (final r in resultados) r.id: r};

      var avanzo = false;
      for (final op in lote) {
        final resultado = porId[op.id];
        if (resultado == null || resultado.estado == 'PENDIENTE') {
          // Fallo temporal del servidor: esta y las siguientes se reenvían en el próximo intento.
          if (!avanzo) throw const SinConexion();
          return;
        }
        if (resultado.estado == 'APLICADA') {
          await _fijar(op);
          await almacen.quitarOperacion(op.id);
        } else {
          await almacen.marcarRechazada(
            op.id,
            resultado.error ?? 'El servidor no aceptó el registro.',
          );
        }
        avanzo = true;
      }
    }
  }

  /// Lo aplicado se escribe en la copia local, por si la descarga que sigue falla.
  Future<void> _fijar(Operacion op) async {
    final dias = await almacen.dias();
    final dia = dias.where((d) => d.id == op.diaId).firstOrNull;
    if (dia != null) await almacen.guardarDia(aplicarOperacion(dia, op));
  }

  Future<void> _bajar() async {
    final descarga = await api.servicios();
    await almacen.reemplazarDias(descarga.dias);
    await almacen.ponerDato(Dato.hoy, descarga.hoy);
    await almacen.ponerDato(Dato.conceptosGasto, descarga.conceptosGasto.join('\n'));
    await almacen.ponerDato(Dato.persona, descarga.persona);
    await almacen.ponerDato(Dato.sincronizadoEn, _ahora().toUtc().toIso8601String());
  }
}
