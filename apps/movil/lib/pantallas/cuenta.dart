import 'package:material_ui/material_ui.dart';

import '../tema.dart';
import '../ui/comunes.dart';
import 'ingreso.dart';

/// Versión que se muestra en Ajustes. Va junto con `version` de `pubspec.yaml`.
const versionApp = '1.0.0';

/// Ajustes: quién usa la app, la apariencia y el cierre de sesión.
class PantallaCuenta extends StatelessWidget {
  const PantallaCuenta({super.key});

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final iniciales = estado.persona
        .split(' ')
        .where((p) => p.isNotEmpty)
        .take(2)
        .map((p) => p[0].toUpperCase())
        .join();
    final pendientes = estado.porEnviar;
    final cuadrilla = estado.agenda.hoy.map((d) => d.cuadrilla).nonNulls.firstOrNull;

    return Scaffold(
      body: Column(children: [
        const Cabecera(titulo: 'Ajustes'),
        Expanded(
          child: ListView(padding: EdgeInsets.zero, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
              child: Row(children: [
                Container(
                  width: 52,
                  height: 52,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Marca.azulSuave, shape: BoxShape.circle),
                  child: Text(
                    iniciales,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      color: Marca.azul,
                    ),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(
                      estado.persona,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                    ),
                    Text(
                      [
                        if (estado.dias.any((d) => d.soyLider)) 'Líder de cuadrilla',
                        ?cuadrilla,
                      ].join(' · '),
                      style: TextStyle(fontSize: 14, color: Marca.textoSuave),
                    ),
                  ]),
                ),
              ]),
            ),
            const Seccion('Apariencia'),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: SegmentedButton<String>(
                showSelectedIcon: false,
                style: SegmentedButton.styleFrom(
                  minimumSize: const Size(52, 52),
                  selectedBackgroundColor: Marca.azulClaro,
                  selectedForegroundColor: Marca.azul,
                  side: BorderSide(color: Marca.bordeCampo),
                ),
                segments: const [
                  ButtonSegment(value: 'AUTO', label: Text('Automático')),
                  ButtonSegment(value: 'CLARO', label: Text('Claro')),
                  ButtonSegment(value: 'OSCURO', label: Text('Oscuro')),
                ],
                selected: {estado.apariencia},
                onSelectionChanged: (valor) => estado.ponerApariencia(valor.first),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(
                'Automático sigue la apariencia de tu teléfono.',
                style: TextStyle(fontSize: 13, color: Marca.textoTenue),
              ),
            ),
            const Seccion('Notificaciones'),
            SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              title: const Text('Cambios en mi programación'),
              subtitle: const Text('Servicio nuevo, cambio de hora o retirado'),
              value: estado.notificarCambios,
              onChanged: estado.ponerNotificarCambios,
            ),
            SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              title: const Text('Lo de mañana'),
              subtitle: const Text('Un recordatorio por la tarde'),
              value: estado.notificarManana,
              onChanged: estado.ponerNotificarManana,
            ),
            const Seccion('Envíos'),
            const FranjaSync(),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 20, 16, 16),
              child: Text(
                'Versión $versionApp · ${pendientes > 0 ? '$pendientes por enviar' : 'Todo enviado'}',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: Marca.textoTenue),
              ),
            ),
          ]),
        ),
        PieFijo(hijos: [
          OutlinedButton.icon(
            onPressed: pendientes > 0 ? null : () => _salir(context),
            icon: const Icon(Icons.logout_rounded, size: 20),
            label: const Text('Cerrar sesión'),
          ),
          Text(
            pendientes > 0
                ? 'Para cerrar sesión primero deben enviarse tus registros pendientes.'
                : 'Para volver a entrar necesitarás señal.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 13, color: Marca.textoTenue),
          ),
        ]),
      ]),
    );
  }

  Future<void> _salir(BuildContext context) async {
    final estado = Alcance.leer(context);
    final confirma = await showDialog<bool>(
      context: context,
      builder: (dialogo) => AlertDialog(
        title: const Text('¿Cerrar sesión?'),
        content: const Text(
          'Para volver a entrar necesitarás tu contraseña y conexión a internet.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogo, false),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialogo, true),
            child: const Text('Cerrar sesión'),
          ),
        ],
      ),
    );
    if (confirma != true || !context.mounted) return;
    final navegador = Navigator.of(context);
    try {
      await estado.salir();
      navegador.popUntil((ruta) => ruta.isFirst);
    } on Object catch (error) {
      if (context.mounted) avisar(context, mensajeDe(error));
    }
  }
}
