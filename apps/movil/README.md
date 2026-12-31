# CITEC Campo (app Android)

App de campo para los técnicos de cuadrilla (REQ-102, REQ-148). El diseño y la API están en [`docs/18-app-de-campo.md`](../../docs/18-app-de-campo.md).

## Qué hace esta primera entrega

- Inicio de sesión (con cambio de la contraseña temporal en el primer ingreso).
- «Hoy» y «Semana»: los servicios de la persona, con horario, cliente, trabajo, lugar y estado.
- «Historial»: lo que la persona ya trabajó, con búsqueda. Los últimos 15 días se ven sin señal.
- El servicio programado: horario, dirección y «Cómo llegar» (abre la app de mapas), indicaciones, tanques, contacto con «Llamar» e «Iniciar servicio».
- El servicio en curso: reloj, gastos, datos de la instalación y «Culminar servicio». Todo funciona sin señal y se envía solo al recuperarla.
- Franja de envío siempre visible y «Envíos», con lo pendiente y lo que el servidor no aceptó.

El diseño sigue la maqueta de DIFFCODE; lo que aún no se construye está en `docs/18-app-de-campo.md`.

## Cómo está armada

| Carpeta | Contenido |
| --- | --- |
| `lib/modelos.dart` | Día de servicio, operación y resultados |
| `lib/datos/` | Base local SQLite (`base_local.dart`), cliente de la API (`api.dart`), copias de las fotos enviadas (`copias_fotos.dart`) |
| `lib/logica/` | Reglas sin pantalla: lo pendiente aplicado sobre lo descargado (`proyeccion.dart`) y la sincronización (`sincronizador.dart`) |
| `lib/estado.dart` | Estado de la app: sesión, agenda, cola y acciones del técnico |
| `lib/pantallas/` | Ingreso, inicio (Hoy y Semana), historial, servicio (detalle, informe, adicionales, incidentes, gastos, cierre), cámara, envíos y cuenta |
| `test/` | Pruebas de la lógica sin señal, con un servidor simulado |

## Desarrollo

Flutter no se instala de forma global: el SDK vive en `.herramientas/flutter`, en la raíz del repositorio (no se versiona). Para usarlo en una terminal Bash:

```bash
source .herramientas/entorno.sh
cd apps/movil
flutter pub get
flutter analyze
flutter test
```

Para probar contra la API local en el emulador de Android (la app ve el equipo como `10.0.2.2`):

```bash
flutter run --dart-define=API_URL=http://10.0.2.2:3310/api
```

## Generar el APK

La dirección de la API se fija al compilar:

```bash
flutter build apk --release --dart-define=API_URL=https://<dominio>/api
```

El archivo queda en `build/app/outputs/flutter-apk/app-release.apk`.

### Firma del APK de entrega

Android solo actualiza una app instalada si el APK nuevo viene firmado con **la misma llave**. Por eso la llave se genera una sola vez, se guarda fuera del repositorio (con copia de respaldo) y se usa en todas las entregas. Si se pierde, los teléfonos tendrían que desinstalar la app para recibir una versión nueva.

1. Generar la llave (una sola vez; pide las contraseñas por teclado):

   ```bash
   keytool -genkeypair -v -keystore citec-campo.jks -alias citec-campo -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Crear `apps/movil/android/key.properties` (Git lo ignora, igual que los `.jks`):

   ```properties
   storeFile=<ruta al archivo .jks>
   storePassword=<contraseña del almacén>
   keyAlias=citec-campo
   keyPassword=<contraseña de la llave>
   ```

3. Compilar con `flutter build apk --release --dart-define=API_URL=https://<dominio>/api`.

Sin `key.properties`, el APK «release» sale firmado con la llave de depuración: sirve para probar, **no para entregar**. Para comprobar con qué llave quedó firmado: `apksigner verify --print-certs app-release.apk`.

### Versión

Cada entrega sube `version` en `pubspec.yaml` (`1.0.1+2`: el número después de `+` debe crecer siempre, o Android rechaza la actualización).

## Integración continua

El job `movil` de `.github/workflows/ci.yml` corre `flutter analyze` y `flutter test` en cada PR. No compila el APK.
