import 'package:material_ui/material_ui.dart';

import '../tema.dart';
import '../ui/comunes.dart';
import 'ingreso.dart';

/// Mi cuenta: quién usa la app y el cierre de sesión.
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

    return Scaffold(
      body: Column(children: [
        const Cabecera(titulo: 'Mi cuenta'),
        Expanded(
          child: ListView(padding: EdgeInsets.zero, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
              child: Row(children: [
                Container(
                  width: 52,
                  height: 52,
                  alignment: Alignment.center,
                  decoration: const BoxDecoration(color: Marca.azulSuave, shape: BoxShape.circle),
                  child: Text(
                    iniciales,
                    style: const TextStyle(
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
                    const Text(
                      'Líder de cuadrilla',
                      style: TextStyle(fontSize: 14, color: Marca.textoSuave),
                    ),
                  ]),
                ),
              ]),
            ),
            const Seccion('Envíos'),
            const FranjaSync(),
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
            style: const TextStyle(fontSize: 13, color: Marca.textoTenue),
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
