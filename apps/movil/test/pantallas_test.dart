import 'dart:async';
import 'dart:convert';

import 'package:citec_campo/datos/almacen.dart';
import 'package:citec_campo/datos/api.dart';
import 'package:citec_campo/estado.dart';
import 'package:citec_campo/modelos.dart';
import 'package:citec_campo/pantallas/detalle.dart';
import 'package:citec_campo/pantallas/hoy.dart';
import 'package:citec_campo/pantallas/informe.dart';
import 'package:citec_campo/servicios/dictado.dart';
import 'package:citec_campo/tema.dart';
import 'package:citec_campo/ui/campo_texto.dart';
import 'package:citec_campo/ui/comunes.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'apoyo.dart';

/// Micrófono de mentira: cada frase termina cuando la prueba lo dice.
class OidoFalso implements Oido {
  final frases = <void Function(String)>[];
  var _fin = Completer<FinDictado>();
  int callado = 0;

  void terminar(FinDictado fin) => _fin.complete(fin);

  @override
  Future<FinDictado> escuchar(void Function(String texto) alOir) {
    frases.add(alOir);
    _fin = Completer<FinDictado>();
    return _fin.future;
  }

  @override
  Future<void> callar() async {
    callado++;
    if (!_fin.isCompleted) _fin.complete(FinDictado.sinVoz);
  }
}

void main() {
  setUpAll(() => initializeDateFormatting('es'));

  /// La app sin señal, con [dia] ya descargado.
  Future<EstadoApp> mostrar(
    WidgetTester tester,
    DiaServicio dia,
    Widget pantalla, {
    http.Client? servidor,
  }) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final almacen = AlmacenEnMemoria();
    await almacen.guardarDia(dia);
    final credenciales = CredencialesEnMemoria();
    await credenciales.guardar('refresco', 'token-de-prueba');
    final estado = EstadoApp(
      almacen: almacen,
      api: ApiCampo(
        base: 'http://prueba/api',
        credenciales: credenciales,
        cliente: servidor ??
            MockClient((_) async => throw http.ClientException('sin señal')),
      ),
      ahora: () => DateTime(2026, 12, 23, 9, 30),
    );
    await estado.abrir();
    await tester.pumpWidget(Alcance(
      estado: estado,
      child: MaterialApp(theme: temaCitec(Brightness.light), home: pantalla),
    ));
    await tester.pump();
    return estado;
  }

  testWidgets('el líder inicia el día y recién ahí ve las tareas', (tester) async {
    final dia = diaDePrueba(fotos: casillerosDePrueba());
    await mostrar(tester, dia, const PantallaDetalle(diaId: 1));
    expect(find.text('Iniciar servicio'), findsOneWidget);
    expect(find.text('Trabajos realizados'), findsNothing);
  });

  testWidgets('un compañero llena el informe, pero no inicia, no cierra ni ve gastos',
      (tester) async {
    for (final estado in [EstadoDia.programado, EstadoDia.enCurso]) {
      final dia = diaDePrueba(estado: estado, soyLider: false, fotos: casillerosDePrueba());
      await mostrar(tester, dia, const PantallaDetalle(diaId: 1));
      expect(find.text('Trabajos realizados'), findsOneWidget);
      expect(find.text('Llenar el informe'), findsOneWidget);
      expect(find.text('Adicionales'), findsOneWidget);
      expect(find.text('Incidentes'), findsOneWidget);
      expect(find.text('Gastos'), findsNothing);
      expect(find.text('Iniciar servicio'), findsNothing);
      expect(find.text('Cerrar servicio'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('el informe junta lo que pide la plantilla y lo agregado', (tester) async {
    final dia = diaDePrueba(
      estado: EstadoDia.enCurso,
      fotos: casillerosDePrueba(),
      puntos: [
        {
          'operacionId': 'p1',
          'descripcion': 'Cambio de manguera demo',
          'tomas': [tomaDePrueba(null, texto: 'La subió la oficina')],
        },
      ],
    );
    final estado = await mostrar(tester, dia, const PantallaInforme(diaId: 1));
    expect(find.text('Tomar la siguiente foto'), findsOneWidget);
    expect(find.text('Agregar otro trabajo'), findsOneWidget);
    expect(find.text('Agregados'), findsOneWidget);

    await tester.tap(find.text('Video de pruebas'));
    await tester.pumpAndSettle();
    expect(estado.operaciones.single.tipo, TipoOperacion.video);

    await tester.tap(find.text('Cambio de manguera demo'));
    await tester.pumpAndSettle();
    expect(find.text('La subió la oficina'), findsOneWidget);
    // Lo que agregó la oficina se ve, pero no se corrige desde la app.
    expect(find.text('Corregir texto'), findsNothing);
    expect(find.text('Volver a tomar'), findsNothing);
  });

  testWidgets('REQ-151: envía el informe y, sin señal, registra el OK del analista',
      (tester) async {
    final dia = diaDePrueba(
      estado: EstadoDia.enCurso,
      analistas: ['Ana Demo', 'Coordinación Demo'],
      puntos: [
        {
          'operacionId': 'p1',
          'descripcion': 'Cambio de manguera demo',
          'tomas': [tomaDePrueba('f1')],
        },
      ],
    );
    final estado = await mostrar(tester, dia, const PantallaDetalle(diaId: 1));
    expect(find.text('Envía el informe: se cierra con el OK del analista.'), findsOneWidget);
    await tester.tap(find.text('Enviar informe al analista'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Enviar'));
    await tester.pumpAndSettle();
    expect(find.text('Enviar informe al analista'), findsNothing);
    expect(find.textContaining('El informe saldrá cuando haya señal'), findsOneWidget);

    await tester.tap(find.text('Registrar el OK del analista'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Registrar el OK'));
    await tester.pumpAndSettle();
    expect(find.text('Elige quién te dio el OK.'), findsOneWidget);
    await tester.tap(find.text('Ana Demo'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Registrar el OK'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Validado internamente con Ana Demo'), findsOneWidget);
    expect(estado.operaciones.map((o) => o.tipo), [
      TipoOperacion.enviarInforme,
      TipoOperacion.okInterno,
    ]);
    expect(estado.operaciones.last.datos, {'analista': 'Ana Demo'});
  });

  testWidgets('REQ-151: devuelto se ve qué falta; aprobado ya no se cambia', (tester) async {
    final punto = {
      'operacionId': 'p1',
      'descripcion': 'Cambio de manguera demo',
      'tomas': [tomaDePrueba('f1')],
    };
    DiaServicio con(Map<String, dynamic> informe) =>
        diaDePrueba(estado: EstadoDia.enCurso, puntos: [punto], informe: informe);
    await mostrar(
      tester,
      con(envioDePrueba('DEVUELTO', nota: 'Falta la foto de la placa')),
      const PantallaInforme(diaId: 1),
    );
    expect(find.textContaining('Falta la foto de la placa'), findsOneWidget);
    expect(find.text('Enviar el informe corregido'), findsOneWidget);
    expect(find.text('Agregar otro trabajo'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());

    await mostrar(tester, con(envioDePrueba('APROBADO')), const PantallaInforme(diaId: 1));
    expect(find.textContaining('Ana Demo dio el OK'), findsOneWidget);
    expect(find.text('Agregar otro trabajo'), findsNothing);
  });

  testWidgets('REQ-158: el día 1 de dos se envía y se cierra solo, y avisa que sigue el 2',
      (tester) async {
    final dia = diaDePrueba(total: 2, estado: EstadoDia.enCurso, puntos: [
      {
        'operacionId': 'p1',
        'descripcion': 'Cambio de manguera demo',
        'tomas': [tomaDePrueba('f1')],
      },
    ]);
    final estado = await mostrar(tester, dia, const PantallaDetalle(diaId: 1));
    expect(find.text('Envía el informe: se cierra con el OK del analista.'), findsOneWidget);
    await tester.tap(find.text('Enviar informe al analista'));
    await tester.pumpAndSettle();
    expect(find.text('¿Enviar el informe del día 1?'), findsOneWidget);
    expect(find.textContaining('1 foto de este día'), findsOneWidget);
    await tester.tap(find.text('Enviar'));
    await tester.pumpAndSettle();
    expect(find.text('Espera el OK del analista para cerrar.'), findsOneWidget);

    await estado.validarInternamente(estado.dia(1)!, 'Ana Demo');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cerrar el día 1'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Cierras solo el día 1. Falta 1 día.'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Cerrar el día 1'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Día 1 cerrado. Falta 1 día.'), findsOneWidget);
    expect(estado.dia(1)!.estado, EstadoDia.ejecutado);
    await tester.pumpAndSettle();
  });

  testWidgets('REQ-159: lo atrasado sigue en Hoy, con su aviso', (tester) async {
    await mostrar(tester, diaDePrueba(fecha: '2026-12-10'), const PantallaInicio());
    expect(find.text('Atrasado'), findsOneWidget);
    await tester.tap(find.text('Cliente ficticio 10'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Este día era el jueves 10 de diciembre'), findsOneWidget);
    expect(find.text('Iniciar servicio'), findsOneWidget);
  });

  testWidgets('REQ-159: sin señal el historial muestra lo del teléfono y lo filtra', (tester) async {
    await mostrar(
      tester,
      diaDePrueba(
        fecha: '2026-12-15',
        estado: EstadoDia.ejecutado,
        informe: envioDePrueba('APROBADO'),
      ),
      const PantallaInicio(),
    );
    expect(find.text('Cliente ficticio 10'), findsNothing, reason: 'ya no es de hoy');
    await tester.tap(find.text('Historial'));
    await tester.pumpAndSettle();
    expect(find.text('Diciembre de 2026'), findsOneWidget);
    expect(find.text('Cliente ficticio 10'), findsOneWidget);
    expect(find.text('Con el OK'), findsOneWidget);
    expect(find.textContaining('Sin señal: aquí ves los últimos 15 días'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'otra cosa');
    await tester.pump();
    expect(find.text('Cliente ficticio 10'), findsNothing);
    await tester.pumpAndSettle(const Duration(milliseconds: 500));
    await tester.tap(find.byTooltip('Borrar la búsqueda'));
    await tester.pumpAndSettle(const Duration(milliseconds: 500));
    await tester.tap(find.text('Cliente ficticio 10'));
    await tester.pumpAndSettle();
    expect(find.byType(PantallaDetalle), findsOneWidget);
  });

  testWidgets('REQ-159: lo antiguo se trae del servidor y solo se consulta', (tester) async {
    final antiguo = diaDePrueba(
      id: 7,
      servicioId: 20,
      fecha: '2026-09-02',
      estado: EstadoDia.ejecutado,
    );
    final consultas = <String>[];
    final servidor = MockClient((peticion) async {
      final ruta = peticion.url.path;
      http.Response json(Object cuerpo) => http.Response(
            jsonEncode(cuerpo),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
      if (ruta.endsWith('/campo/renovar')) return json({'accessToken': 'acceso'});
      if (ruta.endsWith('/campo/historial/7')) return json(jsonDecode(antiguo.aTexto()) as Object);
      if (ruta.endsWith('/campo/historial')) {
        consultas.add(peticion.url.query);
        final pagina = int.parse(peticion.url.queryParameters['pagina']!);
        return json({
          'total': 2,
          'pagina': pagina,
          'porPagina': 1,
          'dias': [
            {
              'id': pagina == 1 ? 6 : 7,
              'numero': 1,
              'total': 1,
              'fecha': pagina == 1 ? '2026-10-05' : '2026-09-02',
              'codigoActa': 'ACTA-DEMO-20',
              'actividad': 'Mantenimiento demo',
              'cliente': pagina == 1 ? 'Cliente ficticio 19' : 'Cliente ficticio 20',
              'numeroInstalacion': '90000020',
              'distrito': 'Lima',
              'fotos': 4,
              'informe': null,
            },
          ],
        });
      }
      throw http.ClientException('sin señal');
    });
    final estado = await mostrar(
      tester,
      diaDePrueba(estado: EstadoDia.ejecutado),
      const PantallaInicio(),
      servidor: servidor,
    );
    await tester.tap(find.text('Historial'));
    await tester.pumpAndSettle();
    expect(find.text('Cliente ficticio 19'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ver más antiguos'));
    await tester.pumpAndSettle();
    expect(consultas, ['pagina=1', 'pagina=2']);
    expect(find.text('Ver más antiguos'), findsNothing);

    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cliente ficticio 20'));
    await tester.pumpAndSettle();
    expect(find.byType(PantallaDetalle), findsOneWidget);
    expect(find.text('Resumen'), findsOneWidget);
    expect(find.text('Ver o registrar gastos'), findsNothing);
    expect(estado.dias.map((d) => d.id), [1], reason: 'lo consultado no entra a la agenda');
  });

  testWidgets('corregir el texto de una foto enviada deja un registro por enviar', (tester) async {
    final casilleros = casillerosDePrueba();
    casilleros[0] = {
      ...casilleros[0],
      'tomas': [tomaDePrueba('f1', texto: 'Fachada')],
    };
    final dia = diaDePrueba(estado: EstadoDia.enCurso, fotos: casilleros);
    final estado = await mostrar(tester, dia, const PantallaPunto(diaId: 1, clave: '1:0'));
    expect(find.textContaining('Marco Demo'), findsOneWidget);
    await tester.tap(find.text('Corregir texto'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Fachada pintada');
    await tester.tap(find.text('Guardar'));
    await tester.pumpAndSettle();
    expect(find.text('Fachada pintada'), findsOneWidget);
    expect(estado.operaciones.single.datos, {'foto': 'f1', 'descripcion': 'Fachada pintada'});
  });

  testWidgets('REQ-150: se dicta una descripción por frases, a continuación de lo escrito',
      (tester) async {
    final oido = CampoTexto.oido = OidoFalso();
    final texto = TextEditingController(text: 'Tanque limpio.');
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: CampoTexto(controlador: texto, pista: 'Describe', maximo: 60),
      ),
    ));
    await tester.tap(find.byTooltip('Dictar'));
    await tester.pump();
    expect(find.textContaining('Escuchando'), findsOneWidget);
    oido.frases.last('se cambió');
    oido.frases.last('se cambió la válvula');
    expect(texto.text, 'Tanque limpio. se cambió la válvula');
    // Una pausa no corta el dictado: sigue escuchando hasta que hay silencio.
    oido.terminar(FinDictado.conVoz);
    await tester.pump();
    oido.frases.last('y se probó con agua jabonosa durante una hora');
    expect(texto.text, hasLength(60), reason: 'respeta el máximo');
    oido.terminar(FinDictado.sinVoz);
    await tester.pump();
    expect(find.textContaining('Escuchando'), findsNothing);

    // Se termina con el mismo botón, y al escribir manda el teclado.
    texto.clear();
    await tester.tap(find.byTooltip('Dictar'));
    await tester.pump();
    oido.frases.last('fuga');
    expect(texto.text, 'Fuga');
    await tester.enterText(find.byType(TextField), 'Fuga corregida');
    await tester.pump();
    expect((texto.text, oido.callado), ('Fuga corregida', 1));

    await tester.tap(find.byTooltip('Dictar'));
    await tester.pump();
    oido.terminar(FinDictado.sinVoz);
    await tester.pump();
    expect(find.textContaining('No se oyó nada'), findsOneWidget);

    await tester.tap(find.byTooltip('Dictar'));
    await tester.pump();
    oido.terminar(FinDictado.noDisponible);
    await tester.pump();
    expect(find.textContaining('No se pudo dictar'), findsOneWidget);
  });
}
