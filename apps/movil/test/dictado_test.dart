import 'dart:async';
import 'dart:convert';

import 'package:citec_campo/servicios/dictado.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:speech_to_text/speech_to_text.dart';

const _canal = MethodChannel('plugin.csdcorp.com/speech_to_text');

/// Un teléfono de mentira que avisa en el mismo orden que Android: primero «terminó» y después el
/// error que lo causó.
class _Telefono {
  _Telefono(this.responder) {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_canal, (llamada) async {
      if (llamada.method == 'listen') {
        final enElTelefono = (llamada.arguments as Map)['onDevice'] as bool;
        intentos.add(enElTelefono);
        unawaited(Future.delayed(const Duration(milliseconds: 20), () => responder(this, enElTelefono)));
      }
      if (llamada.method == 'stop') cortes++;
      return true;
    });
  }

  final Future<void> Function(_Telefono telefono, bool enElTelefono) responder;

  /// `true` por cada intento sin salir del teléfono; `false`, por el servicio de voz de Android.
  final intentos = <bool>[];

  /// Veces que la app dio por terminada la frase.
  int cortes = 0;

  Future<void> avisar(String metodo, Object valor) =>
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.handlePlatformMessage(
        _canal.name,
        _canal.codec.encodeMethodCall(MethodCall(metodo, valor)),
        (_) {},
      );

  Future<void> fallar(String error) async {
    await avisar('notifyStatus', 'notListening');
    await avisar('notifyStatus', 'doneNoResult');
    await avisar('notifyError', jsonEncode({'errorMsg': error, 'permanent': true}));
  }

  Future<void> oir(String texto) async {
    await avisar(
      'textRecognition',
      jsonEncode({
        'alternates': [
          {'recognizedWords': texto, 'confidence': 0.9},
        ],
        'resultType': 2,
      }),
    );
    await avisar('notifyStatus', 'notListening');
    await avisar('notifyStatus', 'done');
  }
}

/// El complemento comparte una sola instancia: cada prueba usa la suya.
OidoDelTelefono _oido() => OidoDelTelefono(SpeechToText.withMethodChannel());

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('sin el español descargado, usa el servicio de voz de Android y lo recuerda', () async {
    final telefono = _Telefono(
      (t, enElTelefono) => enElTelefono
          ? t.fallar('error_language_not_supported')
          : t.oir('se cambió la válvula'),
    );
    final oido = _oido();
    final textos = <String>[];
    expect(await oido.escuchar(textos.add), FinDictado.conVoz);
    expect(textos.last, 'se cambió la válvula');
    expect(telefono.intentos, [true, false]);

    expect(await oido.escuchar(textos.add), FinDictado.conVoz);
    expect(telefono.intentos, [true, false, false]);
  });

  testWidgets('espera a que el micrófono abra y luego corta con la pausa', (tester) async {
    final telefono = _Telefono((t, _) => t.avisar('notifyStatus', 'listening'));
    FinDictado? fin;
    unawaited(_oido().escuchar((_) {}).then((f) => fin = f));
    await tester.pump(const Duration(milliseconds: 50));
    // El servicio de voz tarda 5 s en abrir: no es silencio.
    await tester.pump(const Duration(seconds: 5));
    expect(fin, isNull);

    await telefono.avisar('soundLevelChange', 1.0);
    await tester.pump(const Duration(seconds: 2));
    expect(telefono.cortes, 0);
    await tester.pump(const Duration(seconds: 2));
    expect(telefono.cortes, 1);

    await telefono.fallar('error_speech_timeout');
    await tester.pump(const Duration(seconds: 3));
    expect(fin, FinDictado.sinVoz);
  });

  test('distingue el silencio de no poder transcribir', () async {
    _Telefono((t, _) => t.fallar('error_network'));
    expect(await _oido().escuchar((_) {}), FinDictado.noDisponible);

    _Telefono((t, _) => t.fallar('error_speech_timeout'));
    expect(await _oido().escuchar((_) {}), FinDictado.sinVoz);
  });
}
