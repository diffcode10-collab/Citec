import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

/// Carpeta privada de la app donde quedan las fotos: las que esperan subir y las copias de las
/// enviadas.
Future<String> carpetaDeFotos() async =>
    p.join((await getApplicationDocumentsDirectory()).path, 'fotos');
