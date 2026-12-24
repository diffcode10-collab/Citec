# CITEC Campo (app Android)

App de campo para el líder de cuadrilla (REQ-102). El diseño y la API están en [`docs/18-app-de-campo.md`](../../docs/18-app-de-campo.md).

## Qué hace esta primera entrega

- Inicio de sesión (con cambio de la contraseña temporal en el primer ingreso).
- «Hoy» y «Semana»: los servicios del líder, con horario, cliente, trabajo, lugar y estado.
- El servicio programado: horario, dirección y «Cómo llegar» (abre la app de mapas), indicaciones, tanques, contacto con «Llamar» e «Iniciar servicio».
- El servicio en curso: reloj, gastos, datos de la instalación y «Culminar servicio». Todo funciona sin señal y se envía solo al recuperarla.
- Franja de envío siempre visible y «Envíos», con lo pendiente y lo que el servidor no aceptó.

El diseño sigue la maqueta de DIFFCODE; lo que aún no se construye está en `docs/18-app-de-campo.md`.

## Cómo está armada

| Carpeta | Contenido |
| --- | --- |
| `lib/modelos.dart` | Día de servicio, operación y resultados |
| `lib/datos/` | Base local SQLite (`base_local.dart`), cliente de la API (`api.dart`) |
| `lib/logica/` | Reglas sin pantalla: lo pendiente aplicado sobre lo descargado (`proyeccion.dart`) y la sincronización (`sincronizador.dart`) |
| `lib/estado.dart` | Estado de la app: sesión, agenda, cola y acciones del líder |
| `lib/pantallas/` | Ingreso, inicio (Hoy y Semana), servicio (detalle, gastos, cierre), envíos y cuenta |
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

El archivo queda en `build/app/outputs/flutter-apk/app-release.apk`. El APK de entrega debe firmarse con la llave de CITEC, que no se guarda en el repositorio.
