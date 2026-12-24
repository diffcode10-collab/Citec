import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../datos/api.dart';

/// Dirección de la API. Se fija al compilar:
/// `flutter build apk --dart-define=API_URL=https://ejemplo.pe/api`.
/// Sin definir apunta a la API local vista desde el emulador de Android.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3310/api');

/// Tokens de la sesión en el almacenamiento cifrado de Android (Keystore).
class CredencialesSeguras implements Credenciales {
  static const _almacen = FlutterSecureStorage();

  @override
  Future<String?> leer(String clave) => _almacen.read(key: clave);

  @override
  Future<void> guardar(String clave, String valor) => _almacen.write(key: clave, value: valor);

  @override
  Future<void> borrarTodo() => _almacen.deleteAll();
}
