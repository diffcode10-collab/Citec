import 'dart:async';

import 'package:speech_to_text/speech_to_text.dart';

/// Cómo terminó una frase dictada.
enum FinDictado {
  /// Se oyó algo: se puede seguir escuchando.
  conVoz,

  /// Silencio: la persona ya terminó.
  sinVoz,

  /// La persona no dio permiso para usar el micrófono.
  sinPermiso,

  /// El teléfono no puede transcribir ahora (sin señal y sin el español descargado).
  noDisponible,
}

/// Convierte la voz en texto. No guarda el audio: solo devuelve lo que se entendió.
abstract interface class Oido {
  /// Escucha hasta que la persona hace una pausa. [alOir] recibe lo entendido de esta frase, cada
  /// vez más completo.
  Future<FinDictado> escuchar(void Function(String texto) alOir);

  Future<void> callar();
}

/// El reconocimiento de voz del propio teléfono. Primero pide que no salga de él; si el teléfono no
/// tiene el español descargado, usa el servicio de voz de Android, que necesita señal.
class OidoDelTelefono implements Oido {
  final _voz = SpeechToText();

  /// `null` hasta la primera frase; después, lo que funcionó en este teléfono.
  bool? _enElTelefono;

  Completer<FinDictado>? _frase;
  bool _oyo = false;

  static const _sinIdioma = {
    'error_language_not_supported',
    'error_language_unavailable',
    'error_network',
    'error_network_timeout',
    'error_server',
    'error_server_disconnected',
    'error_client',
  };

  @override
  Future<FinDictado> escuchar(void Function(String texto) alOir) async {
    bool listo;
    try {
      listo = await _voz.initialize(
        onError: (e) => _terminar(_sinIdioma.contains(e.errorMsg)
            ? FinDictado.noDisponible
            : e.errorMsg == 'error_permission'
                ? FinDictado.sinPermiso
                : FinDictado.sinVoz),
        onStatus: (estado) {
          if (estado == SpeechToText.doneStatus) _terminar(FinDictado.sinVoz);
        },
        options: [SpeechToText.androidNoBluetooth],
      );
    } on Exception {
      return FinDictado.noDisponible;
    }
    if (!listo) return FinDictado.sinPermiso;

    final preferido = _enElTelefono ?? true;
    var fin = await _escuchar(alOir, enElTelefono: preferido);
    if (fin == FinDictado.noDisponible && _enElTelefono == null) {
      fin = await _escuchar(alOir, enElTelefono: false);
      if (fin != FinDictado.noDisponible) _enElTelefono = false;
    } else if (fin == FinDictado.conVoz) {
      _enElTelefono = preferido;
    }
    return fin;
  }

  Future<FinDictado> _escuchar(
    void Function(String texto) alOir, {
    required bool enElTelefono,
  }) async {
    final frase = _frase = Completer<FinDictado>();
    _oyo = false;
    try {
      await _voz.listen(
        onResult: (r) {
          if (!identical(frase, _frase) || r.recognizedWords.trim().isEmpty) return;
          _oyo = true;
          alOir(r.recognizedWords.trim());
        },
        listenOptions: SpeechListenOptions(
          localeId: 'es-PE',
          onDevice: enElTelefono,
          listenMode: ListenMode.dictation,
          pauseFor: const Duration(seconds: 3),
          cancelOnError: true,
        ),
      );
    } on Exception {
      _terminar(FinDictado.noDisponible);
    }
    return frase.future;
  }

  void _terminar(FinDictado fin) {
    final frase = _frase;
    if (frase == null || frase.isCompleted) return;
    frase.complete(_oyo ? FinDictado.conVoz : fin);
  }

  @override
  Future<void> callar() async {
    await _voz.stop();
    _terminar(FinDictado.sinVoz);
  }
}
