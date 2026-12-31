import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';
import 'avisos.dart';
import 'cuenta.dart';
import 'detalle.dart';
import 'envios.dart';
import 'historial.dart';

/// Raíz de la app con sesión iniciada: Hoy, Semana, Historial y Envíos.
class PantallaInicio extends StatefulWidget {
  const PantallaInicio({super.key});

  @override
  State<PantallaInicio> createState() => _PantallaInicioState();
}

class _PantallaInicioState extends State<PantallaInicio> {
  int _pestana = 0;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final pendientes = estado.porEnviar + estado.sinAceptar;
    void irAEnvios() => setState(() => _pestana = 3);

    return Scaffold(
      body: switch (_pestana) {
        0 => _Hoy(alVerEnvios: irAEnvios),
        1 => _Semana(alVerEnvios: irAEnvios),
        2 => VistaHistorial(alVerEnvios: irAEnvios),
        _ => const VistaEnvios(),
      },
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: Marca.borde))),
        child: NavigationBar(
          selectedIndex: _pestana,
          onDestinationSelected: (i) => setState(() => _pestana = i),
          destinations: [
            const NavigationDestination(icon: Icon(Icons.today_outlined), label: 'Hoy'),
            const NavigationDestination(icon: Icon(Icons.view_agenda_outlined), label: 'Semana'),
            const NavigationDestination(icon: Icon(Icons.history_rounded), label: 'Historial'),
            NavigationDestination(
              icon: Badge(
                isLabelVisible: pendientes > 0,
                backgroundColor: estado.rechazadas.isEmpty ? Marca.ambarTexto : Marca.error,
                label: Text('$pendientes'),
                child: const Icon(Icons.cloud_outlined),
              ),
              label: 'Envíos',
            ),
          ],
        ),
      ),
    );
  }
}

class _BotonAvisos extends StatelessWidget {
  const _BotonAvisos();

  @override
  Widget build(BuildContext context) {
    final sinLeer = Alcance.de(context).avisosSinLeer;
    return IconButton(
      tooltip: sinLeer == 0 ? 'Avisos' : 'Avisos: $sinLeer sin leer',
      color: Colors.white,
      icon: Badge(
        isLabelVisible: sinLeer > 0,
        backgroundColor: Marca.ambar,
        textColor: Paleta.clara.azulNoche,
        label: Text('$sinLeer'),
        child: const Icon(Icons.notifications_none_rounded),
      ),
      onPressed: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => const PantallaAvisos()),
      ),
    );
  }
}

class BotonCuenta extends StatelessWidget {
  const BotonCuenta({super.key});

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Ajustes',
        color: Colors.white,
        icon: const Icon(Icons.settings_outlined),
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const PantallaCuenta()),
        ),
      );
}

/// Lo de hoy y lo atrasado, en orden de fecha y hora, y, debajo, lo del siguiente día con trabajo.
class _Hoy extends StatelessWidget {
  const _Hoy({required this.alVerEnvios});

  final VoidCallback alVerEnvios;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final agenda = estado.agenda;
    final siguiente = agenda.proximos.isEmpty ? null : agenda.proximos.first.fecha;
    final delSiguiente = agenda.proximos.where((d) => d.fecha == siguiente).toList();
    final esManana = siguiente != null &&
        DateTime.parse(siguiente).difference(DateTime.parse(estado.hoy)).inDays == 1;
    final cuadrilla = agenda.hoy.map((d) => d.cuadrilla).nonNulls.firstOrNull;
    final sinDescarga = estado.sincronizadoEn == null;

    return Column(children: [
      Cabecera(
        titulo: 'Hoy',
        conLogo: true,
        apoyo: [fechaLarga(estado.hoy), ?cuadrilla].join(' · '),
        acciones: const [_BotonAvisos(), BotonCuenta()],
      ),
      FranjaSync(alTocar: alVerEnvios),
      Expanded(
        child: RefreshIndicator(
          onRefresh: estado.sincronizar,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              if (agenda.hoy.isEmpty)
                _Vacio(
                  titulo: sinDescarga
                      ? 'Aún no se descargan tus servicios'
                      : 'No tienes servicios para hoy',
                  texto: sinDescarga
                      ? 'Conéctate a internet y desliza hacia abajo para descargarlos.'
                      : 'Cuando la oficina te programe uno, aparecerá aquí. '
                          'Desliza hacia abajo para actualizar.',
                ),
              for (final dia in agenda.hoy)
                FilaServicio(dia: dia, conFecha: dia.fecha != estado.hoy),
              if (delSiguiente.isNotEmpty) ...[
                Seccion('${esManana ? 'Mañana' : 'Lo que sigue'} · ${diaYNumero(siguiente!)}'),
                for (final dia in delSiguiente) FilaServicio(dia: dia),
              ],
            ],
          ),
        ),
      ),
    ]);
  }
}

/// Próximos días agrupados por fecha. Lo ya trabajado está en el historial.
class _Semana extends StatelessWidget {
  const _Semana({required this.alVerEnvios});

  final VoidCallback alVerEnvios;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final agenda = estado.agenda;
    final fechas = <String, List<DiaServicio>>{};
    for (final dia in agenda.proximos) {
      fechas.putIfAbsent(dia.fecha, () => []).add(dia);
    }

    return Column(children: [
      const Cabecera(
        titulo: 'Semana',
        conLogo: true,
        apoyo: 'Lo que la oficina te programó',
        acciones: [BotonCuenta()],
      ),
      FranjaSync(alTocar: alVerEnvios),
      Expanded(
        child: RefreshIndicator(
          onRefresh: estado.sincronizar,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              if (fechas.isEmpty)
                const _Vacio(
                  titulo: 'Nada programado para los próximos días',
                  texto: 'Aquí verás tus servicios de las próximas dos semanas.',
                ),
              for (final MapEntry(key: fecha, value: dias) in fechas.entries) ...[
                Seccion(fechaLarga(fecha)),
                for (final dia in dias) FilaServicio(dia: dia),
              ],
            ],
          ),
        ),
      ),
    ]);
  }
}

/// Un día de servicio en la lista: la hora en una columna y, al lado, cliente, trabajo y estado.
class FilaServicio extends StatelessWidget {
  const FilaServicio({super.key, required this.dia, this.conFecha = false});

  final DiaServicio dia;
  final bool conFecha;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final ops = estado.operacionesDe(dia.id);
    final porEnviar = ops.where((o) => o.pendiente).length +
        estado.fotos.where((f) => f.diaId == dia.id && f.pendiente).length;
    final rechazadas = ops.where((o) => o.rechazada).length;
    final hecho = dia.estado == EstadoDia.ejecutado;
    final tanques = dia.tanques.where((t) => t.delServicio).toList();
    final fecha = DateTime.parse(dia.fecha);

    return InkWell(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => PantallaDetalle(diaId: dia.id)),
      ),
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Marca.gris))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
            width: 54,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                dia.horaInicio ?? '—',
                style: TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w600,
                  color: Marca.texto,
                  fontFeatures: cifras,
                ),
              ),
              if (dia.horaFin != null)
                Text(
                  dia.horaFin!,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: Marca.textoTenue,
                    fontFeatures: cifras,
                  ),
                ),
              if (conFecha)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    '${fecha.day}/${fecha.month}',
                    style: TextStyle(fontSize: 12.5, color: Marca.textoTenue),
                  ),
                ),
            ]),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                dia.cliente,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                  height: 1.3,
                  color: hecho ? Marca.textoSuave : Marca.texto,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                [
                  [dia.actividad, ?dia.distrito].join(' · '),
                  if (tanques.isNotEmpty && !hecho)
                    tanques.length == 1
                        ? '1 tanque de ${galones(tanques.first.capacidadGal)} gal'
                        : '${tanques.length} tanques',
                ].join('\n'),
                style: TextStyle(fontSize: 14, height: 1.4, color: Marca.textoSuave),
              ),
              const SizedBox(height: 9),
              Wrap(spacing: 8, runSpacing: 6, children: [
                ChipEstado(dia.estado),
                if (dia.sinEjecutar case final informe?)
                  Etiqueta.aviso(informe.porReprogramar ? 'Por reprogramar' : 'No ejecutado')
                else if (estaAtrasado(dia, estado.hoy))
                  const Etiqueta.error('Atrasado', icono: Icons.schedule_rounded),
                if (dia.total > 1)
                  hecho
                      ? Etiqueta.gris('Día ${dia.numero} de ${dia.total}')
                      : Etiqueta.aviso('Día ${dia.numero} de ${dia.total}'),
                if (porEnviar > 0)
                  Etiqueta.aviso('$porEnviar por enviar', icono: Icons.cloud_upload_outlined),
                if (rechazadas > 0)
                  Etiqueta.error(
                    rechazadas == 1 ? '1 no aceptado' : '$rechazadas no aceptados',
                    icono: Icons.error_outline_rounded,
                  ),
              ]),
            ]),
          ),
          Padding(
            padding: EdgeInsets.only(top: 2),
            child: Icon(Icons.chevron_right_rounded, color: Marca.bordeCampo),
          ),
        ]),
      ),
    );
  }
}

class _Vacio extends StatelessWidget {
  const _Vacio({required this.titulo, required this.texto});

  final String titulo;
  final String texto;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(32, 56, 32, 24),
        child: Column(children: [
          Icon(Icons.event_available_outlined, size: 48, color: Marca.azulMedio),
          const SizedBox(height: 14),
          Text(titulo, style: Theme.of(context).textTheme.titleLarge, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text(
            texto,
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 15, height: 1.45, color: Marca.textoSuave),
          ),
        ]),
      );
}
