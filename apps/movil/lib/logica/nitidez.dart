import 'dart:math' as math;
import 'dart:typed_data';

import 'package:image/image.dart' as img;

/// Debajo de este valor la foto se ve movida o desenfocada. Se calibró con 63 fotos reales de
/// expedientes: solo una nítida quedó por debajo, y más del 90 % de sus copias borrosas también.
const nitidezMinima = 0.042;

/// Lado mayor con el que se mide.
const _lado = 800;

/// Qué tan marcados son los bordes finos frente a los gruesos. En una foto nítida los dos cambian a
/// la vez; en una borrosa los finos desaparecen. Al ser una proporción, no depende de la luz ni de
/// cuánto detalle tenga la escena (un tanque liso no parece borroso).
///
/// Se mide en vertical y en horizontal, porque una foto movida solo pierde los bordes de un lado, y
/// en tres tamaños, porque en una muy borrosa el ruido de la cámara pasa por detalle.
double nitidez(img.Image foto) {
  final reducida = math.max(foto.width, foto.height) <= _lado
      ? foto
      : foto.width >= foto.height
          ? img.copyResize(foto, width: _lado, interpolation: img.Interpolation.average)
          : img.copyResize(foto, height: _lado, interpolation: img.Interpolation.average);
  var gris = _Gris.de(reducida);
  var menor = double.infinity;
  for (var i = 0; i < 3 && gris.ancho > 32 && gris.alto > 32; i++) {
    menor = math.min(menor, math.min(gris.detalle(1, 0), gris.detalle(0, 1)));
    gris = gris.mitad();
  }
  return menor;
}

class _Gris {
  _Gris(this.ancho, this.alto, this.valores);

  factory _Gris.de(img.Image foto) {
    final valores = Float32List(foto.width * foto.height);
    var i = 0;
    for (final p in foto) {
      valores[i++] = 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    }
    return _Gris(foto.width, foto.height, valores);
  }

  final int ancho;
  final int alto;
  final Float32List valores;

  /// Energía de los bordes de 1 píxel frente a los de 4, en la dirección ([dx], [dy]).
  double detalle(int dx, int dy) => _energia(dx, dy, 1) / math.max(_energia(dx, dy, 4), 1);

  double _energia(int dx, int dy, int paso) {
    final salto = (dy * ancho + dx) * paso;
    var suma = 0.0;
    var cuantos = 0;
    for (var y = dy * paso; y < alto - dy * paso; y++) {
      for (var x = dx * paso; x < ancho - dx * paso; x++) {
        final i = y * ancho + x;
        final d = valores[i - salto] - 2 * valores[i] + valores[i + salto];
        suma += d * d;
        cuantos++;
      }
    }
    return suma / cuantos;
  }

  _Gris mitad() {
    final w = ancho ~/ 2;
    final h = alto ~/ 2;
    final v = Float32List(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        final i = 2 * y * ancho + 2 * x;
        v[y * w + x] =
            (valores[i] + valores[i + 1] + valores[i + ancho] + valores[i + ancho + 1]) / 4;
      }
    }
    return _Gris(w, h, v);
  }
}
