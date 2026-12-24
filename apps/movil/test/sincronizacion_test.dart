import 'dart:convert';

import 'package:citec_campo/datos/almacen.dart';
import 'package:citec_campo/datos/api.dart';
import 'package:citec_campo/estado.dart';
import 'package:citec_campo/logica/sincronizador.dart';
import 'package:citec_campo/modelos.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'apoyo.dart';

/// Servidor de mentira: guarda lo que recibe y responde lo que la prueba le indica.
class ServidorFalso {
  bool sinSenal = false;
  bool tokenVencido = false;
  bool sesionCerrada = false;
  List<Map<String, dynamic>> dias = [];

  /// Resultado por id de operación; lo que no está aquí se aplica.
  final resultados = <String, Map<String, dynamic>>{};
  final recibidas = <List<String>>[];
  int renovaciones = 0;

  http.Client get cliente => MockClient((peticion) async {
        if (sinSenal) throw http.ClientException('sin señal');
        final ruta = peticion.url.path;
        http.Response json(Object cuerpo, [int estado = 200]) => http.Response(
              jsonEncode(cuerpo),
              estado,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
        if (ruta.endsWith('/campo/login')) {
          return json({
            'accessToken': 'acceso-1',
            'refreshToken': 'refresco-largo-de-prueba',
            'usuario': {'nombre': 'Lucía Demo', 'debeCambiarClave': false},
          });
        }
        if (ruta.endsWith('/campo/renovar')) {
          if (sesionCerrada) return json({'message': 'Sesión no válida'}, 401);
          renovaciones++;
          tokenVencido = false;
          return json({'accessToken': 'acceso-${renovaciones + 1}'});
        }
        if (tokenVencido) return json({'message': 'La sesión expiró'}, 401);
        if (ruta.endsWith('/campo/servicios')) {
          return json({
            'hoy': '2026-12-23',
            'persona': {'id': 1, 'nombre': 'Lucía Demo'},
            'conceptosGasto': ['Alimentación', 'Peaje'],
            'dias': dias,
          });
        }
        if (ruta.endsWith('/campo/operaciones')) {
          final ops = (jsonDecode(peticion.body) as Map)['operaciones'] as List;
          recibidas.add([for (final o in ops) (o as Map)['id'] as String]);
          return json({
            'resultados': [
              for (final o in ops)
                resultados[(o as Map)['id']] ??
                    {'id': o['id'], 'estado': 'APLICADA', 'error': null},
            ],
          });
        }
        return json({'message': 'No existe'}, 404);
      });
}

Map<String, dynamic> _json(DiaServicio dia) => jsonDecode(dia.aTexto()) as Map<String, dynamic>;

void main() {
  late ServidorFalso servidor;
  late AlmacenEnMemoria almacen;
  late ApiCampo api;
  late EstadoApp estado;
  final ahora = DateTime(2026, 12, 23, 9, 30);

  setUp(() async {
    servidor = ServidorFalso()..dias = [_json(diaDePrueba())];
    almacen = AlmacenEnMemoria();
    api = ApiCampo(
      base: 'http://prueba/api',
      credenciales: CredencialesEnMemoria(),
      cliente: servidor.cliente,
    );
    estado = EstadoApp(almacen: almacen, api: api, ahora: () => ahora);
    await estado.ingresar('lider.demo', 'una-clave-de-prueba');
  });

  test('al ingresar descarga los servicios y los deja en el teléfono', () {
    expect(estado.fase, Fase.lista);
    expect(estado.persona, 'Lucía Demo');
    expect(estado.agenda.hoy.single.cliente, 'Cliente ficticio 10');
    expect(estado.conceptosGasto, ['Alimentación', 'Peaje']);
    expect(estado.sincronizadoEn, isNotNull);
    expect(estado.sinConexion, isFalse);
  });

  test('sin señal el trabajo queda hecho en el teléfono y se envía en orden al volver', () async {
    servidor.sinSenal = true;
    final dia = estado.agenda.hoy.single;
    await estado.iniciarDia(dia);
    await estado.registrarGasto(estado.dia(dia.id)!, concepto: 'Peaje', monto: '12.50');
    await estado.cerrarDia(estado.dia(dia.id)!, realizado: 'Cambio de válvula');
    await pumpEventQueue();

    // La pantalla ya lo muestra hecho, marcado como pendiente de envío.
    expect(estado.dia(dia.id)!.estado, EstadoDia.ejecutado);
    expect(estado.dia(dia.id)!.gastos.single.monto, '12.50');
    expect(estado.gastoPorEnviar(estado.dia(dia.id)!.gastos.single), isTrue);
    expect(estado.porEnviar, 3);
    expect(estado.sinConexion, isTrue);
    expect(servidor.recibidas, isEmpty);

    // Vuelve la señal. El servidor ya refleja lo aplicado en su siguiente descarga.
    servidor
      ..sinSenal = false
      ..dias = [_json(estado.dia(dia.id)!)];
    await estado.sincronizar();

    expect(servidor.recibidas, hasLength(1));
    expect(servidor.recibidas.single, hasLength(3));
    final tipos = (await almacen.operaciones()).map((o) => o.tipo);
    expect(tipos, isEmpty);
    expect(estado.porEnviar, 0);
    expect(estado.sinConexion, isFalse);
    expect(estado.dia(dia.id)!.estado, EstadoDia.ejecutado);
  });

  test('lo que el servidor rechaza queda con su motivo y deja de mostrarse como hecho', () async {
    servidor.sinSenal = true;
    final dia = estado.agenda.hoy.single;
    await estado.iniciarDia(dia);
    await pumpEventQueue();
    final op = (await almacen.operaciones()).single;

    servidor
      ..sinSenal = false
      ..resultados[op.id] = {
        'id': op.id,
        'estado': 'RECHAZADA',
        'error': 'El servicio aún no tiene la prevalorización cerrada. Avisa a tu analista',
      };
    await estado.sincronizar();

    expect(estado.rechazadas.single.error, contains('prevalorización'));
    expect(estado.porEnviar, 0);
    expect(estado.dia(dia.id)!.estado, EstadoDia.programado);

    await estado.descartar(estado.rechazadas.single);
    expect(estado.operaciones, isEmpty);
  });

  test('ante un fallo temporal del servidor no se pierde nada ni se salta el orden', () async {
    servidor.sinSenal = true;
    final dia = estado.agenda.hoy.single;
    await estado.iniciarDia(dia);
    await estado.cerrarDia(estado.dia(dia.id)!);
    await pumpEventQueue();
    final ops = await almacen.operaciones();

    // El servidor aplica la primera y no puede procesar la segunda.
    servidor
      ..sinSenal = false
      ..resultados[ops[1].id] = {'id': ops[1].id, 'estado': 'PENDIENTE', 'error': null};
    await estado.sincronizar();
    expect((await almacen.operaciones()).map((o) => o.id), [ops[1].id]);
    expect(estado.porEnviar, 1);

    servidor.resultados.clear();
    await estado.sincronizar();
    expect(await almacen.operaciones(), isEmpty);
    expect(servidor.recibidas.last, [ops[1].id]);
  });

  test('renueva el token vencido sin que la persona lo note', () async {
    servidor.tokenVencido = true;
    await estado.sincronizar();
    expect(servidor.renovaciones, 1);
    expect(estado.fase, Fase.lista);
    expect(estado.sinConexion, isFalse);
  });

  test('si la sesión fue cerrada pide ingresar otra vez y conserva lo pendiente', () async {
    servidor.sinSenal = true;
    await estado.iniciarDia(estado.agenda.hoy.single);
    await pumpEventQueue();

    servidor
      ..sinSenal = false
      ..tokenVencido = true
      ..sesionCerrada = true;
    await estado.sincronizar();
    expect(estado.fase, Fase.sinSesion);
    expect(await almacen.operaciones(), hasLength(1));

    // Al volver a ingresar se envía lo que había quedado.
    servidor
      ..tokenVencido = false
      ..sesionCerrada = false;
    await estado.ingresar('lider.demo', 'una-clave-de-prueba');
    expect(await almacen.operaciones(), isEmpty);
    expect(servidor.recibidas, hasLength(1));
  });

  test('un día que la oficina quitó desaparece de la agenda al sincronizar', () async {
    servidor.dias = [];
    await estado.sincronizar();
    expect(estado.agenda.vacia, isTrue);
  });

  test('el sincronizador informa que no hay conexión sin lanzar errores', () async {
    servidor.sinSenal = true;
    final resultado = await Sincronizador(almacen: almacen, api: api).sincronizar();
    expect(resultado, ResultadoSync.sinConexion);
  });
}
