import '../datos/almacen.dart';
import '../datos/api.dart';
import '../datos/copias_fotos.dart';
import '../modelos.dart';
import 'avisos.dart';
import 'proyeccion.dart';
import 'sincronizador.dart';

/// Notificación por mostrar en el teléfono.
typedef Notificacion = ({String titulo, String texto, int? diaId});

/// Cuánto vale la señal de vida de la app abierta (la renueva cada dos minutos). Vence sola por si
/// Android cierra la app sin aviso.
const vidaEnUso = Duration(minutes: 3);

/// Desde qué hora se recuerda lo de mañana.
const horaRecordatorio = 17;

/// Lo que hace la app cuando está cerrada: envía lo pendiente, descarga lo programado y avisa.
///
/// Si la app está abierta le cede el paso. Aun así pueden coincidir un momento: el servidor no aplica dos veces la misma operación, así
/// que repetir un envío no duplica nada. Devuelve `false` si conviene reintentar (quedó algo por
/// enviar y no hubo señal).
Future<bool> tareaDeFondo({
  required Almacen almacen,
  required ApiCampo api,
  required Future<void> Function(Notificacion) notificar,
  CopiasDeFotos? copias,
  DateTime Function()? ahora,
}) async {
  if (!await api.haySesion()) return true;
  final reloj = ahora ?? DateTime.now;
  // Con la app abierta no hay nada que hacer: ella sincroniza y avisa.
  final uso = DateTime.tryParse(await almacen.dato(Dato.enUso) ?? '');
  if (uso != null && reloj().difference(uso).abs() < vidaEnUso) return true;
  Future<Set<String>> ids() async =>
      {for (final a in avisosDeTexto(await almacen.dato(Dato.avisos))) a.id};

  final antes = await ids();
  final resultado = await Sincronizador(
    almacen: almacen,
    api: api,
    copias: copias,
    ahora: ahora,
  ).sincronizar();

  if (await almacen.dato(Dato.notificarCambios) != 'NO') {
    final nuevos = avisosDeTexto(await almacen.dato(Dato.avisos))
        .where((a) => !a.leido && !antes.contains(a.id));
    for (final a in nuevos) {
      await notificar((titulo: a.titulo, texto: a.texto, diaId: a.diaId));
    }
  }
  if (resultado != ResultadoSync.sesionVencida) {
    await _recordarManana(almacen, notificar, reloj());
  }

  if (resultado != ResultadoSync.sinConexion) return true;
  final quedan = (await almacen.operaciones()).any((o) => o.pendiente) ||
      (await almacen.fotos()).any((f) => f.pendiente);
  return !quedan;
}

/// «Mañana tienes 3 servicios», una sola vez por fecha y con lo que haya en el teléfono (también
/// sin señal).
Future<void> _recordarManana(
  Almacen almacen,
  Future<void> Function(Notificacion) notificar,
  DateTime ahora,
) async {
  if (ahora.hour < horaRecordatorio) return;
  if (await almacen.dato(Dato.notificarManana) == 'NO') return;
  final manana = fechaTexto(DateTime(ahora.year, ahora.month, ahora.day + 1));
  if (await almacen.dato(Dato.recordado) == manana) return;

  final dias = proyectar(
    await almacen.dias(),
    await almacen.operaciones(),
    await almacen.fotos(),
  ).where((d) => d.fecha == manana && d.estado == EstadoDia.programado).toList()
    ..sort((a, b) => (a.horaInicio ?? '99').compareTo(b.horaInicio ?? '99'));
  if (dias.isEmpty) return;

  final primero = dias.first;
  await notificar((
    titulo: dias.length == 1 ? 'Mañana tienes 1 servicio' : 'Mañana tienes ${dias.length} servicios',
    texto: [
      if (dias.length > 1) 'El primero:',
      ?primero.horaInicio,
      primero.cliente,
    ].join(' '),
    diaId: dias.length == 1 ? primero.id : null,
  ));
  await almacen.ponerDato(Dato.recordado, manana);
}

/// `AAAA-MM-DD`.
String fechaTexto(DateTime f) {
  String dos(int n) => n.toString().padLeft(2, '0');
  return '${f.year}-${dos(f.month)}-${dos(f.day)}';
}
