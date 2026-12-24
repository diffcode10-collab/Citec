import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';

/// Envíos: qué falta llegar al sistema y qué no aceptó, por servicio.
/// Es la pantalla que responde «¿ya se subió mi trabajo?».
class VistaEnvios extends StatelessWidget {
  const VistaEnvios({super.key});

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final porDia = <int, List<Operacion>>{};
    for (final op in estado.operaciones) {
      porDia.putIfAbsent(op.diaId, () => []).add(op);
    }
    final fotosPorDia = <int, List<FotoLocal>>{};
    for (final foto in estado.fotos) {
      porDia.putIfAbsent(foto.diaId, () => []);
      fotosPorDia.putIfAbsent(foto.diaId, () => []).add(foto);
    }

    return Column(children: [
      const Cabecera(titulo: 'Envíos', conLogo: true, apoyo: 'Lo que falta llegar al sistema'),
      const FranjaSync(),
      Expanded(
        child: RefreshIndicator(
          onRefresh: estado.sincronizar,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              if (porDia.isEmpty)
                Padding(
                  padding: EdgeInsets.fromLTRB(32, 56, 32, 8),
                  child: Column(children: [
                    Icon(Icons.cloud_done_outlined, size: 48, color: Marca.exito),
                    SizedBox(height: 14),
                    Text(
                      'Todo lo que registraste ya llegó a la oficina.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 16, height: 1.4, color: Marca.textoSuave),
                    ),
                  ]),
                ),
              for (final MapEntry(key: diaId, value: ops) in porDia.entries) ...[
                Seccion(estado.dia(diaId)?.cliente ?? 'Servicio'),
                for (final op in ops) _FilaOperacion(op, dia: estado.dia(diaId)),
                ..._fotos(context, fotosPorDia[diaId] ?? const [], estado.dia(diaId)),
              ],
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
                child: OutlinedButton.icon(
                  onPressed: estado.sincronizando ? null : estado.sincronizar,
                  icon: const Icon(Icons.sync_rounded, size: 20),
                  label: Text(estado.sincronizando ? 'Enviando…' : 'Enviar ahora'),
                ),
              ),
              if (estado.porEnviar > 0)
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: Aviso.info(
                    texto: 'El envío se hace solo cuando vuelve la señal, con la app abierta. '
                        'Las fotos pesan más: con poca señal pueden tardar. '
                        'No borres la app ni cierres sesión hasta ver «Todo enviado».',
                  ),
                ),
            ],
          ),
        ),
      ),
    ]);
  }
}

/// Las fotos por enviar van en un solo renglón (pueden ser muchas); cada rechazada, en el suyo.
List<Widget> _fotos(BuildContext context, List<FotoLocal> fotos, DiaServicio? dia) {
  final porEnviar = fotos.where((f) => f.pendiente).toList();
  final peso = porEnviar.fold(0, (suma, f) => suma + f.bytes);
  String nombre(FotoLocal foto) => switch (foto.destino) {
        FotoLocal.gasto => 'Comprobante de gasto',
        FotoLocal.reporte => 'Sustento',
        _ => dia?.casilleros.where(foto.esDe).firstOrNull?.descripcion ?? 'Foto del servicio',
      };
  return [
    if (porEnviar.isNotEmpty)
      Linea(
        inicio: const Redondo.aviso(Icons.photo_camera_outlined),
        titulo: porEnviar.length == 1 ? '1 foto por enviar' : '${porEnviar.length} fotos por enviar',
        detalle: '${textoPeso(peso)} restantes',
      ),
    for (final foto in fotos.where((f) => f.rechazada))
      Linea(
        inicio: const Redondo.error(Icons.photo_camera_outlined),
        titulo: 'Foto · ${nombre(foto)}',
        detalle: 'No se aceptó: ${foto.error ?? 'el servidor no dio el motivo'}',
        fin: TextButton(
          style: TextButton.styleFrom(foregroundColor: Marca.error),
          onPressed: () => Alcance.leer(context).descartarFoto(foto),
          child: const Text('Quitar'),
        ),
      ),
  ];
}

/// Qué registró el líder, con el detalle que le permite reconocerlo.
String nombreDeRegistro(Operacion op, DiaServicio? dia) {
  final datos = op.datos;
  switch (op.tipo) {
    case TipoOperacion.gasto:
      final simbolo = datos['moneda'] == 'USD' ? 'US\$' : 'S/';
      return 'Gasto · ${datos['concepto']} · $simbolo ${datos['monto']}';
    case TipoOperacion.video:
      final casillero = dia?.casilleros
          .where((c) =>
              c.plantillaItemId == datos['plantillaItemId'] && c.tanqueId == datos['tanqueId'])
          .firstOrNull;
      return 'Video · ${casillero?.descripcion ?? 'marcado'}';
    case TipoOperacion.trabajo:
      final trabajo = dia?.trabajos.where((t) => t.lineaId == datos['lineaId']).firstOrNull;
      return '${datos['realizado'] == false ? 'Desmarcado' : 'Hecho'} · '
          '${trabajo?.descripcion ?? 'partida'}';
    case TipoOperacion.adicional:
      return 'Adicional · ${datos['descripcion']}';
    case TipoOperacion.incidente:
      return 'Incidente · ${datos['descripcion']}';
    default:
      return TipoOperacion.nombre(op.tipo);
  }
}

class _FilaOperacion extends StatelessWidget {
  const _FilaOperacion(this.op, {this.dia});

  final Operacion op;
  final DiaServicio? dia;

  @override
  Widget build(BuildContext context) {
    final nombre = nombreDeRegistro(op, dia);
    final icono = switch (op.tipo) {
      TipoOperacion.gasto => Icons.receipt_long_outlined,
      TipoOperacion.video => Icons.videocam_outlined,
      TipoOperacion.trabajo => Icons.build_outlined,
      TipoOperacion.adicional => Icons.playlist_add_rounded,
      TipoOperacion.incidente => Icons.warning_amber_rounded,
      TipoOperacion.noEjecutado || TipoOperacion.reprogramar => Icons.event_repeat_outlined,
      _ => Icons.schedule_rounded,
    };

    if (op.rechazada) {
      return Linea(
        inicio: Redondo.error(icono),
        titulo: nombre,
        detalle: 'No se aceptó: ${op.error ?? 'el servidor no dio el motivo'}',
        fin: TextButton(
          style: TextButton.styleFrom(foregroundColor: Marca.error),
          onPressed: () => Alcance.leer(context).descartar(op),
          child: const Text('Quitar'),
        ),
      );
    }
    return Linea(
      inicio: Redondo.aviso(icono),
      titulo: nombre,
      detalle: 'Guardado a las ${horaDe(op.ocurridoEn)} · por enviar',
    );
  }
}
