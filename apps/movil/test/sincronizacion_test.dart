import 'dart:convert';
import 'dart:io';

import 'package:citec_campo/logica/avisos.dart';
import 'package:citec_campo/datos/almacen.dart';
import 'package:citec_campo/datos/api.dart';
import 'package:citec_campo/datos/copias_fotos.dart';
import 'package:citec_campo/estado.dart';
import 'package:citec_campo/logica/segundo_plano.dart';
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

  /// Ids de las fotos recibidas, en orden (con repeticiones si el teléfono reenvía).
  final fotos = <String>[];
  bool fotoSeCorta = false;

  /// Tipo declarado de cada archivo recibido: el servidor real rechaza lo que no sea JPG.
  final tiposDeFoto = <String?>[];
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
            'hasta': '2027-01-06',
            'persona': {'id': 1, 'nombre': 'Lucía Demo'},
            'conceptosGasto': ['Alimentación', 'Peaje'],
            'dias': dias,
          });
        }
        if (ruta.endsWith('/campo/fotos')) {
          if (fotoSeCorta) throw http.ClientException('se cortó la señal');
          final cuerpo = latin1.decode(peticion.bodyBytes);
          tiposDeFoto.add(RegExp(r'content-type: ([a-z/]+)').firstMatch(cuerpo)?.group(1));
          final id = RegExp(r'name="id"\r\n\r\n([0-9a-f-]+)').firstMatch(cuerpo)!.group(1)!;
          fotos.add(id);
          return json(resultados[id] ?? {'id': id, 'estado': 'APLICADA', 'error': null});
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

  test('la primera descarga no avisa; después avisa lo nuevo y lo que cambió de hora', () async {
    expect(estado.avisos, isEmpty);
    servidor.dias = [
      _json(diaDePrueba(horaInicio: '11:00')),
      _json(diaDePrueba(id: 7, fecha: '2026-12-24')),
      // Entró en la ventana de fechas al pasar los días: no es un servicio nuevo.
      _json(diaDePrueba(id: 8, fecha: '2027-01-07')),
    ];
    await estado.sincronizar();
    expect(estado.avisos.map((a) => a.tipo), [AvisoCampo.cambio, AvisoCampo.nuevo]);
    expect(estado.avisosSinLeer, 2);

    await estado.marcarAvisosLeidos();
    expect(estado.avisosSinLeer, 0);
    await estado.sincronizar();
    expect(estado.avisos, hasLength(2));
  });

  test('REQ-151: avisa cuando el analista responde el informe', () async {
    Future<void> con(String envio, {String? nota}) {
      servidor.dias = [
        _json(diaDePrueba(estado: EstadoDia.enCurso, informe: envioDePrueba(envio, nota: nota))),
      ];
      return estado.sincronizar();
    }

    await con('ENVIADO');
    expect(estado.esperandoOk, isTrue);
    expect(estado.avisos, isEmpty);
    await con('DEVUELTO', nota: 'Falta la placa');
    await con('ENVIADO');
    await con('APROBADO');
    await con('APROBADO');
    expect(estado.esperandoOk, isFalse);
    expect(estado.avisos.map((a) => a.titulo), ['Informe aprobado', 'Informe devuelto']);
    expect(estado.avisos.last.texto, contains('Falta la placa'));
  });

  test('la apariencia elegida sobrevive al cierre de sesión', () async {
    await estado.ponerApariencia('OSCURO');
    await estado.salir();
    expect(await almacen.dato(Dato.apariencia), 'OSCURO');
  });

  group('fotos del servicio', () {
    late Directory carpeta;

    setUp(() async {
      carpeta = await Directory.systemTemp.createTemp('citec_fotos');
      servidor.dias = [
        _json(diaDePrueba(estado: EstadoDia.enCurso, fotos: casillerosDePrueba())),
      ];
      await estado.sincronizar();
    });

    tearDown(() async {
      try {
        await carpeta.delete(recursive: true);
      } on FileSystemException {
        // En Windows el antivirus puede retener un instante un archivo recién leído.
      }
    });

    // Subir una foto lee un archivo de verdad: `pumpEventQueue` no espera esa lectura.
    Future<void> quieto() async {
      await pumpEventQueue();
      while (estado.sincronizando) {
        await Future<void>.delayed(const Duration(milliseconds: 5));
      }
    }

    Future<void> sincronizado() async {
      await quieto();
      await estado.sincronizar();
      await quieto();
    }

    Future<String> archivo(String nombre) async {
      final ruta = '${carpeta.path}/$nombre';
      await File(ruta).writeAsBytes([0xff, 0xd8, 0xff, 0xd9]);
      return ruta;
    }

    FotoTomada foto(String ruta) =>
        (ruta: ruta, bytes: 4, tomadaEn: ahora, latitud: -12.05, longitud: -77.04);

    test('la foto queda en el teléfono sin señal y se sube sola al volver', () async {
      servidor.sinSenal = true;
      final dia = estado.agenda.hoy.single;
      final ruta = await archivo('a.jpg');
      await estado.registrarFoto(dia, dia.casilleros.first, foto(ruta));
      await quieto();

      expect(estado.porEnviar, 1);
      expect(estado.dia(dia.id)!.casilleros.first.completo, isTrue);
      expect(servidor.fotos, isEmpty);

      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.fotos, hasLength(1));
      expect(servidor.tiposDeFoto, ['image/jpeg']);
      expect(estado.porEnviar, 0);
      expect(File(ruta).existsSync(), isFalse, reason: 'la copia local se borra al confirmarse');
    });

    test('si la señal se corta a mitad, las fotos que llegaron no se repiten', () async {
      servidor.sinSenal = true;
      final dia = estado.agenda.hoy.single;
      for (final nombre in ['a.jpg', 'b.jpg']) {
        await estado.registrarFoto(
          estado.dia(dia.id)!,
          dia.casilleros.first,
          foto(await archivo(nombre)),
        );
      }
      await quieto();
      servidor
        ..sinSenal = false
        ..fotoSeCorta = true;
      await sincronizado();
      expect(estado.sinConexion, isTrue);
      expect(estado.porEnviar, 2);

      servidor.fotoSeCorta = false;
      await sincronizado();
      expect(servidor.fotos.toSet(), hasLength(2));
      expect(servidor.fotos, hasLength(2));
      expect(estado.porEnviar, 0);
    });

    test('una foto rechazada queda a la vista con su motivo y se puede quitar', () async {
      servidor.sinSenal = true;
      final dia = estado.agenda.hoy.single;
      final ruta = await archivo('c.jpg');
      await estado.registrarFoto(dia, dia.casilleros.first, foto(ruta));
      await quieto();
      final id = estado.fotos.single.id;
      servidor
        ..sinSenal = false
        ..resultados[id] = {'id': id, 'estado': 'RECHAZADA', 'error': 'El servicio está anulado'};
      await sincronizado();

      expect(estado.fotos.single.rechazada, isTrue);
      expect(estado.sinAceptar, 1);
      expect(estado.fotos.single.error, 'El servicio está anulado');
      expect(estado.dia(dia.id)!.casilleros.first.completo, isFalse);
      await estado.descartarFoto(estado.fotos.single);
      expect(estado.fotos, isEmpty);
      expect(File(ruta).existsSync(), isFalse);
    });

    test('el comprobante sube después del gasto y apunta a él', () async {
      servidor.sinSenal = true;
      final dia = estado.agenda.hoy.single;
      await estado.registrarGasto(
        dia,
        concepto: 'Peaje',
        monto: '12.50',
        pagador: 'LIDER',
        comprobante: foto(await archivo('boleta.jpg')),
      );
      await quieto();
      final gasto = estado.operaciones.single;
      expect(gasto.datos['pagador'], 'LIDER');
      expect(estado.fotos.single.referencia, gasto.id);
      expect(estado.fotos.single.aEnvio(), containsPair('destino', 'GASTO'));
      expect(estado.fotos.single.aEnvio().containsKey('plantillaItemId'), isFalse);
      // El comprobante no cuenta como foto de la lista del servicio.
      expect(estado.dia(dia.id)!.casilleros.every((c) => c.fotos == 0), isTrue);

      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas.last, [gasto.id]);
      expect(servidor.fotos, hasLength(1));
      expect(estado.porEnviar, 0);
    });

    test('un comprobante no sube mientras su gasto siga en la cola', () async {
      final dia = estado.agenda.hoy.single;
      final gasto = operacionDePrueba('00000000-0000-4000-8000-000000000001', TipoOperacion.gasto,
          datos: {'concepto': 'Peaje', 'monto': '5.00'});
      await almacen.agregarFoto(FotoLocal(
        id: '00000000-0000-4000-8000-000000000002',
        servicioId: dia.servicioId,
        diaId: dia.id,
        plantillaItemId: 0,
        tanqueId: null,
        ruta: await archivo('boleta.jpg'),
        tomadaEn: ahora,
        bytes: 4,
        destino: FotoLocal.gasto,
        referencia: gasto.id,
      ));
      // El gasto fue rechazado: el comprobante no se envía y queda a la vista.
      await almacen.agregarOperacion(gasto.con(estado: EstadoOperacion.rechazada, error: 'x'));
      await sincronizado();
      expect(servidor.fotos, isEmpty);
      expect(estado.fotos.single.rechazada, isTrue);
    });

    test('el adicional viaja antes que su foto de sustento', () async {
      final dia = estado.agenda.hoy.single;
      servidor.sinSenal = true;
      await estado.registrarAdicional(
        dia,
        descripcion: ' Cambio de manguera ',
        cantidad: '3',
        foto: foto(await archivo('sustento.jpg')),
      );
      await quieto();
      final op = estado.operaciones.single;
      expect(op.datos, {'descripcion': 'Cambio de manguera', 'cantidad': '3'});
      expect(estado.fotos.single.aEnvio(), containsPair('destino', 'REPORTE'));
      expect(estado.fotos.single.aEnvio(), containsPair('referencia', op.id));
      final adicional = estado.dia(dia.id)!.adicionales.single;
      expect(estado.adicionalPorEnviar(adicional), isTrue);

      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas.last, [op.id]);
      expect(servidor.fotos, hasLength(1));
      expect(estado.porEnviar, 0);
    });

    test('REQ-148: el trabajo agregado viaja antes que sus fotos, con su texto', () async {
      servidor.sinSenal = true;
      final dia = estado.agenda.hoy.single;
      final clave = await estado.agregarTrabajo(dia, ' Cambio de manguera ');
      final punto = estado.dia(dia.id)!.puntos.single;
      expect(punto.clave, clave);
      await estado.registrarFoto(
        dia,
        punto,
        foto(await archivo('antes.jpg')),
        momento: Momento.antes,
        descripcion: ' Manguera rota ',
      );
      // Mientras no se envía, corregir el texto no agrega registros.
      await estado.describirFoto(dia, estado.dia(dia.id)!.puntos.single.tomas.single, 'Agrietada');
      await quieto();
      final op = estado.operaciones.single;
      expect(op.tipo, TipoOperacion.punto);
      expect(op.datos, {'descripcion': 'Cambio de manguera'});
      final envio = estado.fotos.single.aEnvio();
      expect(envio, containsPair('destino', 'PUNTO'));
      expect(envio, containsPair('referencia', op.id));
      expect(envio, containsPair('momento', 'ANTES'));
      expect(envio, containsPair('descripcion', 'Agrietada'));

      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas.last, [op.id]);
      expect(servidor.fotos, hasLength(1));
      expect(estado.porEnviar, 0);
    });

    test('REQ-151: el envío, el OK y el cierre esperan a las fotos; lo demás no', () async {
      servidor.sinSenal = true;
      DiaServicio dia() => estado.agenda.hoy.single;
      await estado.agregarTrabajo(dia(), 'Trabajo demo');
      await estado.registrarFoto(dia(), dia().puntos.single, foto(await archivo('i.jpg')));
      await estado.enviarInforme(dia());
      await estado.validarInternamente(dia(), 'Ana Demo');
      await estado.cerrarDia(dia());
      await quieto();
      final [punto, envio, ok, cierre] = estado.operaciones;
      expect(estado.agenda.hoy.single.estado, EstadoDia.ejecutado);

      // Vuelve la señal, pero la foto se corta: solo sale el trabajo.
      servidor
        ..sinSenal = false
        ..fotoSeCorta = true;
      await sincronizado();
      expect(servidor.recibidas, [
        [punto.id],
      ]);
      expect(estado.operaciones.map((o) => o.id), [envio.id, ok.id, cierre.id]);

      servidor.fotoSeCorta = false;
      await sincronizado();
      expect(servidor.fotos, hasLength(1));
      expect(servidor.recibidas.last, [envio.id, ok.id, cierre.id]);
      expect(estado.porEnviar, 0);
    });

    test('REQ-158: dos días sin señal salen en orden, cada uno con sus fotos', () async {
      servidor
        ..dias = [
          _json(diaDePrueba(total: 2, estado: EstadoDia.enCurso)),
          _json(diaDePrueba(id: 2, numero: 2, total: 2)),
        ]
        ..sinSenal = false;
      await sincronizado();
      servidor
        ..sinSenal = true
        ..recibidas.clear();
      DiaServicio dia(int id) => estado.dia(id)!;
      Future<void> trabajar(int id) async {
        await estado.agregarTrabajo(dia(id), 'Trabajo demo $id');
        await estado.registrarFoto(dia(id), dia(id).puntos.last, foto(await archivo('$id.jpg')));
        await estado.enviarInforme(dia(id));
        await estado.validarInternamente(dia(id), 'Ana Demo');
        await estado.cerrarDia(dia(id));
      }

      await trabajar(1);
      await estado.iniciarDia(dia(2));
      await trabajar(2);
      await quieto();
      final [punto1, envio1, ok1, cierre1, inicio2, punto2, envio2, ok2, cierre2] =
          [for (final o in estado.operaciones) o.id];
      final [foto1, foto2] = [for (final f in estado.fotos) f.id];

      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas, [
        [punto1],
        [envio1, ok1, cierre1, inicio2, punto2],
        [envio2, ok2, cierre2],
      ]);
      expect(servidor.fotos, [foto1, foto2]);
      expect(estado.porEnviar, 0);
    });

    test('REQ-158: un compañero también junta dos días, y ninguno espera al otro', () async {
      servidor
        ..dias = [
          _json(diaDePrueba(total: 2, soyLider: false, estado: EstadoDia.enCurso)),
          _json(diaDePrueba(id: 2, numero: 2, total: 2, soyLider: false)),
        ]
        ..sinSenal = false;
      await sincronizado();
      servidor
        ..sinSenal = true
        ..recibidas.clear();
      for (final id in [1, 2]) {
        await estado.agregarTrabajo(estado.dia(id)!, 'Trabajo demo $id');
        await estado.registrarFoto(
          estado.dia(id)!,
          estado.dia(id)!.puntos.last,
          foto(await archivo('$id.jpg')),
        );
        await estado.enviarInforme(estado.dia(id)!);
      }
      await quieto();
      final [punto1, envio1, punto2, envio2] = [for (final o in estado.operaciones) o.id];
      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas, [
        [punto1],
        [envio1, punto2],
        [envio2],
      ]);
      expect(servidor.fotos, hasLength(2));
      expect(estado.porEnviar, 0);
    });

    test('REQ-148: la foto enviada se sigue viendo sin señal hasta que el servicio sale', () async {
      final conCopias = EstadoApp(
        almacen: almacen,
        api: api,
        copias: CopiasDeFotos(carpeta.path),
        ahora: () => ahora,
      );
      await conCopias.abrir();
      Future<void> listo() async {
        await conCopias.sincronizar();
        while (conCopias.sincronizando) {
          await Future<void>.delayed(const Duration(milliseconds: 5));
        }
      }

      final dia = conCopias.agenda.hoy.single;
      servidor.sinSenal = true;
      final ruta = await archivo('a.jpg');
      await conCopias.registrarFoto(dia, dia.casilleros.first, foto(ruta));
      final id = conCopias.fotos.single.id;
      final enviada = conCopias.dia(dia.id)!;
      // El servidor ya la devuelve en la descarga que sigue al envío.
      servidor
        ..sinSenal = false
        ..dias = [_json(enviada)];
      await listo();
      final toma = conCopias.dia(dia.id)!.casilleros.first.tomas.single;
      expect(File(ruta).existsSync(), isFalse);
      expect(conCopias.archivoDe(toma)!.existsSync(), isTrue);

      // Corregir lo ya enviado sí es un registro nuevo.
      servidor.sinSenal = true;
      await conCopias.describirFoto(dia, toma, 'Fachada completa');
      expect(conCopias.operaciones.single.datos, {'foto': id, 'descripcion': 'Fachada completa'});
      expect(
        conCopias.dia(dia.id)!.casilleros.first.tomas.single.descripcion,
        'Fachada completa',
      );

      servidor
        ..sinSenal = false
        ..dias = [];
      await listo();
      expect(CopiasDeFotos(carpeta.path).archivo(id).existsSync(), isFalse);
    });

    test('el video solo se marca y viaja como un registro más', () async {
      final dia = estado.agenda.hoy.single;
      final video = dia.casilleros.firstWhere((c) => c.esVideo);
      servidor.sinSenal = true;
      await estado.marcarVideo(dia, video, grabado: true);
      await quieto();
      expect(estado.dia(dia.id)!.casilleros.firstWhere((c) => c.esVideo).verificado, isTrue);
      servidor.sinSenal = false;
      await sincronizado();
      expect(servidor.recibidas.last, hasLength(1));
    });
  });

  group('con la app cerrada', () {
    late List<Notificacion> mostradas;
    Future<bool> tarea({DateTime? a}) => tareaDeFondo(
          almacen: almacen,
          api: api,
          notificar: (n) async => mostradas.add(n),
          ahora: () => a ?? ahora,
        );
    setUp(() => mostradas = []);

    test('envía lo pendiente al volver la señal y, sin ella, pide reintentar', () async {
      servidor.sinSenal = true;
      await estado.iniciarDia(estado.agenda.hoy.single);
      await pumpEventQueue();
      expect(await tarea(), isFalse);

      servidor.sinSenal = false;
      expect(await tarea(), isTrue);
      expect(servidor.recibidas.last, hasLength(1));
      expect(await almacen.operaciones(), isEmpty);
    });

    test('notifica una vez cada cambio y respeta el ajuste', () async {
      servidor.dias = [_json(diaDePrueba(horaInicio: '11:00'))];
      await tarea();
      await tarea();
      expect(mostradas.single.titulo, 'Cambio de horario');
      expect(mostradas.single.diaId, 1);

      await estado.ponerNotificarCambios(false);
      servidor.dias = [_json(diaDePrueba(horaInicio: '12:00'))];
      await tarea();
      expect(mostradas, hasLength(1));
      expect(avisosDeTexto(await almacen.dato(Dato.avisos)), hasLength(2));
    });

    test('recuerda lo de mañana por la tarde, una sola vez y también sin señal', () async {
      servidor.dias = [
        _json(diaDePrueba(id: 2, fecha: '2026-12-24', horaInicio: '14:00')),
        _json(diaDePrueba(id: 3, fecha: '2026-12-24')),
      ];
      await estado.sincronizar();
      servidor.sinSenal = true;
      await tarea(a: DateTime(2026, 12, 23, 16, 59));
      expect(mostradas, isEmpty);
      await tarea(a: DateTime(2026, 12, 23, 17, 5));
      await tarea(a: DateTime(2026, 12, 23, 18));
      expect(mostradas.single.titulo, 'Mañana tienes 2 servicios');
      expect(mostradas.single.texto, contains('08:00'));
    });

    test('cede el paso a la app abierta, salvo que su señal de vida haya vencido', () async {
      servidor.dias = [_json(diaDePrueba(horaInicio: '11:00'))];
      await almacen.ponerDato(Dato.enUso, ahora.toUtc().toIso8601String());
      await tarea();
      expect(mostradas, isEmpty);
      await tarea(a: ahora.add(const Duration(minutes: 4)));
      expect(mostradas, hasLength(1));

      await estado.ponerEnUso(true);
      await estado.ponerEnUso(false);
      servidor.dias = [_json(diaDePrueba(horaInicio: '12:00'))];
      await tarea(a: ahora);
      expect(mostradas, hasLength(2));
    });

    test('sin sesión no hace nada', () async {
      await estado.salir();
      expect(await tarea(a: DateTime(2026, 12, 23, 18)), isTrue);
      expect(mostradas, isEmpty);
    });
  });
}
