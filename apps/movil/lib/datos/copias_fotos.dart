import 'dart:io';
import 'dart:typed_data';

import 'package:path/path.dart' as p;

/// Copias en el teléfono de las fotos del informe que ya llegaron al servidor, propias o de los
/// compañeros: así se pueden ver sin señal. Se borran cuando el servicio sale de la lista.
class CopiasDeFotos {
  CopiasDeFotos(this.carpeta);

  /// La misma carpeta donde la cámara guarda las fotos por enviar.
  final String carpeta;

  static const _prefijo = 'enviada-';

  File archivo(String fotoId) => File(p.join(carpeta, '$_prefijo$fotoId.jpg'));

  /// La foto se envió: su archivo pasa a ser la copia.
  Future<void> conservar(String ruta, String fotoId) async {
    try {
      await File(ruta).rename(archivo(fotoId).path);
    } on FileSystemException {
      // Sin copia se vuelve a pedir al servidor cuando haga falta.
    }
  }

  Future<void> guardar(String fotoId, Uint8List bytes) async {
    try {
      await Directory(carpeta).create(recursive: true);
      await archivo(fotoId).writeAsBytes(bytes, flush: true);
    } on FileSystemException {
      // El teléfono sin espacio no impide ver la foto ahora.
    }
  }

  /// Deja solo las copias de [vigentes]. No toca las fotos que esperan subirse.
  Future<void> limpiar(Set<String> vigentes) async {
    final directorio = Directory(carpeta);
    if (!await directorio.exists()) return;
    await for (final archivo in directorio.list()) {
      final nombre = p.basename(archivo.path);
      if (archivo is! File || !nombre.startsWith(_prefijo)) continue;
      if (vigentes.contains(p.basenameWithoutExtension(nombre).substring(_prefijo.length))) continue;
      try {
        await archivo.delete();
      } on FileSystemException {
        // Se limpia en la siguiente descarga.
      }
    }
  }
}
