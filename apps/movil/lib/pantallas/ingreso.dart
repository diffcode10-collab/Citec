import 'package:material_ui/material_ui.dart';

import '../datos/api.dart';
import '../tema.dart';
import '../ui/comunes.dart';

/// Texto para la persona a partir de un error de la API.
String mensajeDe(Object error) => switch (error) {
      SinConexion() => 'No hay señal. Necesitas conexión para ingresar.',
      ErrorApi(:final mensaje) => mensaje,
      _ => 'No se pudo completar. Intenta de nuevo.',
    };

/// Inicio de sesión. Solo se necesita señal la primera vez: después la app abre con sus datos.
class PantallaIngreso extends StatefulWidget {
  const PantallaIngreso({super.key});

  @override
  State<PantallaIngreso> createState() => _PantallaIngresoState();
}

class _PantallaIngresoState extends State<PantallaIngreso> {
  final _usuario = TextEditingController();
  final _clave = TextEditingController();
  bool _enviando = false;
  bool _verClave = false;
  String? _error;

  @override
  void dispose() {
    _usuario.dispose();
    _clave.dispose();
    super.dispose();
  }

  Future<void> _ingresar() async {
    if (_usuario.text.trim().isEmpty || _clave.text.isEmpty) {
      setState(() => _error = 'Escribe tu usuario y tu contraseña.');
      return;
    }
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      await Alcance.leer(context).ingresar(_usuario.text, _clave.text);
    } on Object catch (error) {
      if (mounted) setState(() => _error = mensajeDe(error));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Scaffold(
      backgroundColor: Marca.superficie,
      appBar: const PreferredSize(
        preferredSize: Size.fromHeight(4),
        child: SafeArea(child: ColoredBox(color: Marca.ambar, child: SizedBox(height: 4, width: double.infinity))),
      ),
      body: SafeArea(
        child: Center(
          // La franja ámbar de arriba es el único acento de marca de esta pantalla.
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Align(
                      alignment: Alignment.center,
                      child: Image.asset(
                        'assets/marca/logo-citec.png',
                        height: 72,
                        semanticLabel: 'CITEC Services Perú',
                      ),
                    ),
                    const SizedBox(height: 28),
                    Text('Ingresa a Campo', style: texto.headlineMedium),
                    const SizedBox(height: 6),
                    Text(
                      'Usa el usuario que te dio tu coordinador.',
                      style: texto.bodyLarge?.copyWith(color: Marca.textoSuave),
                    ),
                    const SizedBox(height: 28),
                    TextField(
                      controller: _usuario,
                      enabled: !_enviando,
                      autocorrect: false,
                      enableSuggestions: false,
                      textCapitalization: TextCapitalization.none,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(labelText: 'Usuario'),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _clave,
                      enabled: !_enviando,
                      obscureText: !_verClave,
                      textInputAction: TextInputAction.done,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _ingresar(),
                      decoration: InputDecoration(
                        labelText: 'Contraseña',
                        suffixIcon: IconButton(
                          tooltip: _verClave ? 'Ocultar contraseña' : 'Ver contraseña',
                          icon: Icon(
                            _verClave ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                          ),
                          onPressed: () => setState(() => _verClave = !_verClave),
                        ),
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 14),
                      Aviso.error(texto: _error!),
                    ],
                    const SizedBox(height: 22),
                    FilledButton(
                      onPressed: _enviando ? null : _ingresar,
                      child: _enviando
                          ? const SizedBox.square(
                              dimension: 22,
                              child: CircularProgressIndicator(strokeWidth: 2.5),
                            )
                          : const Text('Ingresar'),
                    ),
                    const SizedBox(height: 28),
                    Text(
                      'Necesitas señal solo esta vez.',
                      textAlign: TextAlign.center,
                      style: texto.bodySmall,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Primer ingreso: la contraseña temporal se cambia antes de usar la app.
class PantallaCambioClave extends StatefulWidget {
  const PantallaCambioClave({super.key});

  @override
  State<PantallaCambioClave> createState() => _PantallaCambioClaveState();
}

class _PantallaCambioClaveState extends State<PantallaCambioClave> {
  final _actual = TextEditingController();
  final _nueva = TextEditingController();
  final _repetida = TextEditingController();
  bool _enviando = false;
  String? _error;

  @override
  void dispose() {
    _actual.dispose();
    _nueva.dispose();
    _repetida.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    String? error;
    if (_actual.text.isEmpty) {
      error = 'Escribe la contraseña temporal que te dieron.';
    } else if (_nueva.text.length < 10) {
      error = 'La contraseña nueva debe tener al menos 10 caracteres.';
    } else if (_nueva.text != _repetida.text) {
      error = 'Las dos contraseñas nuevas no coinciden.';
    }
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      await Alcance.leer(context).cambiarClave(_actual.text, _nueva.text);
    } on Object catch (e) {
      if (mounted) setState(() => _error = mensajeDe(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    InputDecoration campo(String etiqueta, [String? ayuda]) =>
        InputDecoration(labelText: etiqueta, helperText: ayuda);
    return Scaffold(
      backgroundColor: Marca.superficie,
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 40, 24, 32),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Crea tu contraseña', style: texto.headlineMedium),
            const SizedBox(height: 6),
            Text(
              'Es tu primer ingreso. Cambia la contraseña temporal por una que solo tú conozcas.',
              style: texto.bodyLarge?.copyWith(color: Marca.textoSuave),
            ),
            const SizedBox(height: 26),
            TextField(
              controller: _actual,
              obscureText: true,
              enabled: !_enviando,
              textInputAction: TextInputAction.next,
              decoration: campo('Contraseña temporal'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _nueva,
              obscureText: true,
              enabled: !_enviando,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.newPassword],
              decoration: campo('Contraseña nueva', 'Al menos 10 caracteres.'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _repetida,
              obscureText: true,
              enabled: !_enviando,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _guardar(),
              decoration: campo('Repite la contraseña nueva'),
            ),
            if (_error != null) ...[
              const SizedBox(height: 14),
              Aviso.error(texto: _error!),
            ],
            const SizedBox(height: 22),
            FilledButton(
              onPressed: _enviando ? null : _guardar,
              child: Text(_enviando ? 'Guardando…' : 'Guardar y continuar'),
            ),
          ]),
        ),
      ),
    );
  }
}
