import 'package:material_ui/material_ui.dart';

import '../logica/avisos.dart';
import '../tema.dart';
import '../ui/comunes.dart';
import 'detalle.dart';

/// Avisos: lo que cambió en la programación desde la última vez que miró.
class PantallaAvisos extends StatefulWidget {
  const PantallaAvisos({super.key});

  @override
  State<PantallaAvisos> createState() => _PantallaAvisosState();
}

class _PantallaAvisosState extends State<PantallaAvisos> {
  /// Los que estaban sin leer al entrar: se siguen viendo resaltados mientras la pantalla está
  /// abierta, aunque ya cuenten como leídos.
  Set<String> _recientes = const {};
  bool _iniciada = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_iniciada) return;
    _iniciada = true;
    final estado = Alcance.leer(context);
    _recientes = {
      for (final a in estado.avisos)
        if (!a.leido) a.id,
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => estado.marcarAvisosLeidos());
  }

  String _grupo(DateTime cuando, String hoy) {
    final dias = DateTime.parse(hoy)
        .difference(DateTime(cuando.year, cuando.month, cuando.day))
        .inDays;
    return dias <= 0 ? 'Hoy' : (dias == 1 ? 'Ayer' : 'Antes');
  }

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final avisos = estado.avisos;
    final grupos = <String, List<AvisoCampo>>{};
    for (final a in avisos) {
      grupos.putIfAbsent(_grupo(a.cuando, estado.hoy), () => []).add(a);
    }

    return Scaffold(
      body: Column(children: [
        Cabecera(
          titulo: 'Avisos',
          apoyo: _recientes.isEmpty
              ? null
              : (_recientes.length == 1 ? '1 sin leer' : '${_recientes.length} sin leer'),
        ),
        Expanded(
          child: avisos.isEmpty
              ? Padding(
                  padding: const EdgeInsets.fromLTRB(32, 56, 32, 24),
                  child: Column(children: [
                    Icon(Icons.notifications_none_rounded, size: 48, color: Marca.azulMedio),
                    const SizedBox(height: 14),
                    Text(
                      'No tienes avisos',
                      style: Theme.of(context).textTheme.titleLarge,
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Aquí verás cuando la oficina te programe un servicio, '
                      'le cambie la hora, lo retire de tu lista o responda un adicional o el informe.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 15, height: 1.45, color: Marca.textoSuave),
                    ),
                  ]),
                )
              : ListView(padding: const EdgeInsets.only(bottom: 24), children: [
                  for (final grupo in grupos.entries) ...[
                    Seccion(grupo.key),
                    for (final aviso in grupo.value)
                      _FilaAviso(aviso: aviso, reciente: _recientes.contains(aviso.id)),
                  ],
                ]),
        ),
      ]),
    );
  }
}

class _FilaAviso extends StatelessWidget {
  const _FilaAviso({required this.aviso, required this.reciente});

  final AvisoCampo aviso;
  final bool reciente;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = aviso.diaId == null ? null : estado.dia(aviso.diaId!);
    final redondo = switch (aviso.tipo) {
      AvisoCampo.nuevo => const Redondo(Icons.add_task_rounded),
      AvisoCampo.cambio => const Redondo.aviso(Icons.schedule_rounded),
      AvisoCampo.autorizado => const Redondo.ok(Icons.check_rounded),
      AvisoCampo.rechazado => const Redondo.error(Icons.close_rounded),
      _ => const Redondo.gris(Icons.event_busy_outlined),
    };

    return InkWell(
      onTap: dia == null
          ? null
          : () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => PantallaDetalle(diaId: dia.id)),
              ),
      child: Container(
        color: reciente ? Marca.azulSuave : null,
        padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          redondo,
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                aviso.titulo,
                style: TextStyle(
                  fontSize: 15.5,
                  fontWeight: reciente ? FontWeight.w700 : FontWeight.w600,
                  color: Marca.texto,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                aviso.texto,
                style: TextStyle(fontSize: 14.5, height: 1.35, color: Marca.textoSuave),
              ),
              const SizedBox(height: 4),
              Text(
                horaDe(aviso.cuando),
                style: TextStyle(fontSize: 12.5, color: Marca.textoTenue, fontFeatures: cifras),
              ),
            ]),
          ),
          if (dia != null) Icon(Icons.chevron_right_rounded, color: Marca.bordeCampo),
        ]),
      ),
    );
  }
}
