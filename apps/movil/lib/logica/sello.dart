import 'dart:typed_data';

import 'package:image/image.dart' as img;

/// Lo que viaja al hilo que sella la foto.
typedef PedidoSello = ({Uint8List bytes, List<String> lineas});

/// Lado mayor de la foto guardada: suficiente para el informe y liviana para subir con poca señal.
const ladoMaximoFoto = 1600;

/// Líneas del sello: fecha y hora, coordenadas con su precisión y el acta. Solo ASCII, que es lo
/// que trae la fuente incrustada.
List<String> lineasDeSello({
  required DateTime momento,
  required String acta,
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
  return [fecha, lugar, acta.replaceAll(RegExp(r'[^\x20-\x7E]'), '?')];
}

/// Endereza la foto, la reduce y le graba el sello en una franja al pie. Si no se puede leer,
/// devuelve los bytes tal cual: la foto no se pierde por el sello.
Uint8List sellarFoto(PedidoSello pedido) {
  img.Image? leida;
  try {
    leida = img.decodeJpg(pedido.bytes);
  } on Object {
    leida = null;
  }
  if (leida == null) return pedido.bytes;
  var foto = img.bakeOrientation(leida);
  if (foto.width > ladoMaximoFoto || foto.height > ladoMaximoFoto) {
    foto = foto.width >= foto.height
        ? img.copyResize(foto, width: ladoMaximoFoto, interpolation: img.Interpolation.average)
        : img.copyResize(foto, height: ladoMaximoFoto, interpolation: img.Interpolation.average);
  }
  const margen = 16;
  const renglon = 30;
  final franja = pedido.lineas.length * renglon + margen;
  final arriba = (foto.height - franja).clamp(0, foto.height - 1);
  img.fillRect(
    foto,
    x1: 0,
    y1: arriba,
    x2: foto.width - 1,
    y2: foto.height - 1,
    color: img.ColorRgba8(0, 0, 0, 150),
  );
  for (final (i, linea) in pedido.lineas.indexed) {
    img.drawString(
      foto,
      linea,
      font: img.arial24,
      x: margen,
      y: arriba + margen ~/ 2 + i * renglon,
      color: img.ColorRgb8(255, 255, 255),
    );
  }
  return img.encodeJpg(foto, quality: 82);
}
