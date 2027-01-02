import 'dart:typed_data';

import 'package:image/image.dart' as img;

import 'nitidez.dart';

/// Lo que viaja al hilo que sella la foto.
typedef PedidoSello = ({Uint8List bytes, List<String> lineas});

/// La foto sellada y si conviene volver a tomarla.
typedef FotoSellada = ({Uint8List bytes, bool borrosa});

/// Lado mayor de la foto guardada: suficiente para el informe y liviana para subir con poca señal.
const ladoMaximoFoto = 1600;

/// Líneas del sello: fecha y hora, coordenadas con su precisión y la instalación con su número.
List<String> lineasDeSello({
  required DateTime momento,
  required String instalacion,
  required String numero,
  double? latitud,
  double? longitud,
  double? precision,
}) {
  String dos(int n) => n.toString().padLeft(2, '0');
  final fecha = '${dos(momento.day)}/${dos(momento.month)}/${momento.year} '
      '${dos(momento.hour)}:${dos(momento.minute)}:${dos(momento.second)}';
  final lugar = latitud == null || longitud == null
      ? 'Sin GPS'
      : '${latitud.toStringAsFixed(5)}, ${longitud.toStringAsFixed(5)}'
          '${precision == null ? '' : ' (+/-${precision.round()} m)'}';
  return [fecha, lugar, '${instalacion.trim()} - ${numero.trim()}'];
}

/// La fuente incrustada solo trae letras sin tilde: la marca se dibuja aparte, sobre la letra.
const _conMarca = {
  'á': ('a', _tilde), 'é': ('e', _tilde), 'í': ('i', _tilde), 'ó': ('o', _tilde), //
  'ú': ('u', _tilde), 'ñ': ('n', _virgulilla), 'ü': ('u', _dieresis),
  'Á': ('A', _tilde), 'É': ('E', _tilde), 'Í': ('I', _tilde), 'Ó': ('O', _tilde), //
  'Ú': ('U', _tilde), 'Ñ': ('N', _virgulilla), 'Ü': ('U', _dieresis),
};

/// Trazos de cada marca, desde el centro de la letra y su borde superior.
const _tilde = [(-1, -2, 3, -6)];
const _virgulilla = [(-5, -3, -2, -5), (-2, -5, 2, -3), (2, -3, 5, -5)];
const _dieresis = [(-4, -4, -3, -4), (3, -4, 4, -4)];

/// Signos frecuentes en los nombres que la fuente tampoco trae.
String _simplificar(String texto) => texto
    .replaceAll(RegExp('[–—]'), '-')
    .replaceAll(RegExp('[‘’´`]'), "'")
    .replaceAll(RegExp('[“”]'), '"')
    .replaceAll('°', '.')
    .replaceAll('º', '.');

img.BitmapFontCharacter? _letra(String c) =>
    img.arial24.characters[(_conMarca[c]?.$1 ?? c).codeUnitAt(0)];

int _ancho(String texto) =>
    texto.split('').fold(0, (suma, c) => suma + (_letra(c)?.xAdvance ?? 0));

/// Reparte una línea en las que hagan falta para que quepa en la foto.
List<String> _renglones(String linea, int maximo) {
  final renglones = <String>[];
  var actual = '';
  for (final palabra in _simplificar(linea).split(' ')) {
    final junto = actual.isEmpty ? palabra : '$actual $palabra';
    if (actual.isNotEmpty && _ancho(junto) > maximo) {
      renglones.add(actual);
      actual = palabra;
    } else {
      actual = junto;
    }
  }
  return [...renglones, actual];
}

void _escribir(img.Image foto, String texto, {required int x, required int y}) {
  final blanco = img.ColorRgb8(255, 255, 255);
  for (final c in texto.split('')) {
    final letra = _letra(c);
    if (letra == null) continue;
    final marca = _conMarca[c];
    img.drawChar(
      foto,
      marca?.$1 ?? c,
      font: img.arial24,
      x: x + letra.xOffset,
      y: y + letra.yOffset,
      color: blanco,
    );
    for (final (x1, y1, x2, y2) in marca?.$2 ?? const <(int, int, int, int)>[]) {
      final centro = x + letra.xOffset + letra.width ~/ 2;
      img.drawLine(
        foto,
        x1: centro + x1,
        y1: y + letra.yOffset + y1,
        x2: centro + x2,
        y2: y + letra.yOffset + y2,
        color: blanco,
        thickness: 2,
      );
    }
    x += letra.xAdvance;
  }
}

/// Endereza la foto, la reduce, mide su nitidez y le graba el sello en una franja al pie. Si no se
/// puede leer, devuelve los bytes tal cual: la foto no se pierde por el sello.
FotoSellada sellarFoto(PedidoSello pedido) {
  img.Image? leida;
  try {
    leida = img.decodeJpg(pedido.bytes);
  } on Object {
    leida = null;
  }
  if (leida == null) return (bytes: pedido.bytes, borrosa: false);
  var foto = img.bakeOrientation(leida);
  if (foto.width > ladoMaximoFoto || foto.height > ladoMaximoFoto) {
    foto = foto.width >= foto.height
        ? img.copyResize(foto, width: ladoMaximoFoto, interpolation: img.Interpolation.average)
        : img.copyResize(foto, height: ladoMaximoFoto, interpolation: img.Interpolation.average);
  }
  // Antes del sello: sus letras son nítidas y engañarían a la medida.
  final borrosa = nitidez(foto) < nitidezMinima;
  const margen = 16;
  const renglon = 32;
  final renglones = [
    for (final linea in pedido.lineas) ..._renglones(linea, foto.width - margen * 2),
  ];
  final franja = renglones.length * renglon + margen;
  final arriba = (foto.height - franja).clamp(0, foto.height - 1);
  img.fillRect(
    foto,
    x1: 0,
    y1: arriba,
    x2: foto.width - 1,
    y2: foto.height - 1,
    color: img.ColorRgba8(0, 0, 0, 150),
  );
  for (final (i, texto) in renglones.indexed) {
    _escribir(foto, texto, x: margen, y: arriba + margen ~/ 2 + i * renglon);
  }
  return (bytes: img.encodeJpg(foto, quality: 82), borrosa: borrosa);
}
