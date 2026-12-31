import 'dart:io';

import 'package:uuid/uuid.dart';

import '../datos/almacen.dart';
import '../datos/api.dart';
import '../datos/copias_fotos.dart';
import '../modelos.dart';
import 'avisos.dart';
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

  /// Última fecha que cubría la descarga anterior.
  static const hasta = 'hasta';
  static const avisos = 'avisos';
  static const apariencia = 'apariencia';

  /// Notificaciones del teléfono que la persona apagó (`NO`).
  static const notificarCambios = 'notificarCambios';
  static const notificarManana = 'notificarManana';

  /// Última señal de vida de la app abierta (vacío al salir de ella).
  static const enUso = 'enUso';

  /// Última fecha que ya se recordó con «Mañana tienes…».
  static const recordado = 'recordado';
}

/// Sincroniza el teléfono con el servidor: primero sube la cola, después las fotos y al final
/// baja lo programado.
///
/// El orden importa (no se cierra un día que no se inició), así que la cola se envía en el orden
/// en que se hicieron las cosas y se detiene ante el primer fallo temporal.
class Sincronizador {
  Sincronizador({
    required this.almacen,
    required this.api,
    this.copias,
    DateTime Function()? ahora,
  }) : _ahora = ahora ?? DateTime.now;

  final Almacen almacen;
  final ApiCampo api;

  /// Dónde quedan las fotos del informe ya enviadas, para verlas sin señal.
  final CopiasDeFotos? copias;
  final DateTime Function() _ahora;

  static const _porEnvio = 50;

  Future<ResultadoSync> sincronizar() async {
    try {
      await _subir();
      // El envío del informe espera a sus fotos, y el día siguiente, a ese envío. Sin señal se
      // pueden haber juntado varios días: cada vuelta libera el que sigue.
      while (await _subirFotos()) {
        await _subir();
      }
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
      final cola = (await almacen.operaciones()).where((o) => o.pendiente).toList();
      final espera = enEsperaDeFotos(cola, await almacen.fotos());
      final pendientes = cola.where((o) => !espera.containsKey(o.id)).toList();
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
    for (final dia in await almacen.dias()) {
      final nuevo = aplicarOperacion(dia, op);
      if (!identical(nuevo, dia)) await almacen.guardarDia(nuevo);
    }
  }

  /// Las fotos van después de los registros (el servidor las acepta con el día ya iniciado) y de
  /// una en una: si se corta la señal, las que llegaron no se repiten. Devuelve si alguna salió de
  /// la cola.
  Future<bool> _subirFotos() async {
    var avanzo = false;
    final pendientes = (await almacen.fotos()).where((f) => f.pendiente).toList();
    for (final foto in pendientes) {
      // Una foto espera a los registros de su día: si alguno sigue en cola (se hizo mientras esta
      // sincronización ya corría), el servidor aún no sabe del inicio o del gasto. Sube en la
      // siguiente vuelta.
      // No cuenta el envío del informe de ese día, que es el que espera a las fotos.
      final cola = await almacen.operaciones();
      final espera = enEsperaDeFotos(
        cola.where((o) => o.pendiente).toList(),
        await almacen.fotos(),
      );
      if (cola.any((o) => o.pendiente && o.diaId == foto.diaId && espera[o.id] != foto.diaId)) {
        continue;
      }
      // Desde aquí la foto sale de la cola, aceptada o rechazada, o se corta el envío.
      avanzo = true;
      if (foto.destino != FotoLocal.casillero && cola.any((o) => o.id == foto.referencia)) {
        // Su registro fue rechazado: la foto no tiene a dónde ir.
        await almacen.marcarFotoRechazada(
          foto.id,
          switch (foto.destino) {
            FotoLocal.gasto => 'El gasto de este comprobante no se aceptó.',
            FotoLocal.punto => 'El trabajo de esta foto no se aceptó.',
            _ => 'El registro de esta foto no se aceptó.',
          },
        );
        continue;
      }
      ResultadoOperacion resultado;
      try {
        resultado = await api.subirFoto(foto);
      } on FileSystemException {
        await almacen.marcarFotoRechazada(foto.id, 'La foto ya no está en el teléfono.');
        continue;
      } on ErrorApi catch (error) {
        // Un 4xx es definitivo para esta foto (por ejemplo, pesa demasiado); lo demás se reintenta.
        if (error.estado < 400 || error.estado >= 500) rethrow;
        await almacen.marcarFotoRechazada(foto.id, error.mensaje);
        continue;
      }
      if (resultado.estado == 'PENDIENTE') throw const SinConexion();
      if (resultado.estado != 'APLICADA') {
        await almacen.marcarFotoRechazada(
          foto.id,
          resultado.error ?? 'El servidor no aceptó la foto.',
        );
        continue;
      }
      for (final dia in await almacen.dias()) {
        final nuevo = aplicarFoto(dia, foto);
        if (!identical(nuevo, dia)) await almacen.guardarDia(nuevo);
      }
      await _corregirTexto(foto);
      await almacen.quitarFoto(foto.id);
      if (copias != null && foto.esDelInforme) {
        await copias!.conservar(foto.ruta, foto.id);
      } else {
        await _borrar(foto.ruta);
      }
    }
    return avanzo;
  }

  /// Si el texto cambió mientras la foto subía, el cambio viaja después como una corrección.
  Future<void> _corregirTexto(FotoLocal enviada) async {
    final actual = (await almacen.fotos()).where((f) => f.id == enviada.id).firstOrNull;
    if (actual == null || actual.descripcion == enviada.descripcion) return;
    await almacen.agregarOperacion(Operacion(
      id: const Uuid().v4(),
      tipo: TipoOperacion.describir,
      servicioId: enviada.servicioId,
      diaId: enviada.diaId,
      ocurridoEn: _ahora(),
      datos: {'foto': enviada.id, 'descripcion': actual.descripcion},
    ));
  }

  static Future<void> _borrar(String ruta) async {
    try {
      await File(ruta).delete();
    } on FileSystemException {
      // Si el archivo ya no está, no hay nada que limpiar.
    }
  }

  Future<void> _bajar() async {
    final descarga = await api.servicios();
    await _avisar(descarga);
    await almacen.reemplazarDias(descarga.dias);
    await almacen.ponerDato(Dato.hoy, descarga.hoy);
    await almacen.ponerDato(Dato.conceptosGasto, descarga.conceptosGasto.join('\n'));
    await almacen.ponerDato(Dato.persona, descarga.persona);
    await almacen.ponerDato(Dato.sincronizadoEn, _ahora().toUtc().toIso8601String());
    if (descarga.hasta != null) await almacen.ponerDato(Dato.hasta, descarga.hasta!);
    await copias?.limpiar({
      for (final dia in descarga.dias)
        for (final punto in dia.informe)
          for (final toma in punto.tomas) ?toma.id,
    });
  }

  /// Guarda como avisos lo que cambió respecto de la descarga anterior. La primera descarga no
  /// avisa nada, y un día que solo entró en la ventana de fechas no cuenta como nuevo.
  Future<void> _avisar(Descarga descarga) async {
    final hastaPrevio = await almacen.dato(Dato.hasta);
    if (await almacen.dato(Dato.sincronizadoEn) == null || hastaPrevio == null) return;
    final nuevos = avisosDeCambios(
      await almacen.dias(),
      descarga.dias,
      hoy: descarga.hoy,
      cuando: _ahora(),
    ).where((a) {
      if (a.tipo != AvisoCampo.nuevo) return true;
      final dia = descarga.dias.firstWhere((d) => d.id == a.diaId);
      return dia.fecha.compareTo(hastaPrevio) <= 0;
    }).toList();
    if (nuevos.isEmpty) return;
    final guardados = avisosDeTexto(await almacen.dato(Dato.avisos));
    // La app abierta y la tarea de fondo pueden notar el mismo cambio a la vez.
    nuevos.removeWhere((n) => guardados.any((g) =>
        g.tipo == n.tipo &&
        g.texto == n.texto &&
        n.cuando.difference(g.cuando).abs() < const Duration(minutes: 10)));
    await almacen.ponerDato(Dato.avisos, avisosATexto([...nuevos, ...guardados]));
  }
}
