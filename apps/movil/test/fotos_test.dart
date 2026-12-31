import 'dart:math' as math;
import 'dart:typed_data';

import 'package:citec_campo/logica/proyeccion.dart';
import 'package:citec_campo/logica/sello.dart';
import 'package:citec_campo/modelos.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;

import 'apoyo.dart';

void main() {
  DiaServicio dia({int numero = 1, int total = 1, int id = 1}) => diaDePrueba(
        id: id,
        numero: numero,
        total: total,
        estado: EstadoDia.enCurso,
        fotos: casillerosDePrueba(),
      );

  test('sin fotos, faltan las tres obligatorias y no se puede culminar', () {
    expect(fotosObligatoriasPendientes(dia()), 3);
    expect(resumenFotos(dia()), '0 de 4 · faltan 3 obligatorias');
    expect(motivoNoCulminar(dia()), isNotNull);
    expect(siguienteFoto(dia())!.descripcion, 'Fachada de la instalación');
  });

  test('las fotos por enviar ya cuentan, y el antes y después pide las dos', () {
    final fotos = [fotoDePrueba('a', 1), fotoDePrueba('b', 2, momento: Momento.antes)];
    final [proyectado] = proyectar([dia()], const [], fotos);
    final [fachada, valvula, _, _] = proyectado.casilleros;
    expect(fachada.completo, isTrue);
    expect(valvula.tieneAntes, isTrue);
    expect(valvula.completo, isFalse);
    expect(valvula.momentoQueFalta, Momento.despues);
    expect(resumenFotos(proyectado), '1 de 4 · faltan 2 obligatorias');
    // Después de la fachada toca la válvula; el video no se fotografía.
    expect(siguienteFoto(proyectado, desde: fachada.clave)!.clave, valvula.clave);
  });

  test('con todo lo obligatorio se envía el informe, y con el OK se culmina', () {
    final fotos = [
      fotoDePrueba('a', 1),
      fotoDePrueba('b', 2, momento: Momento.antes),
      fotoDePrueba('c', 2, momento: Momento.despues),
    ];
    final video = operacionDePrueba('v', TipoOperacion.video, datos: {
      'plantillaItemId': 3,
      'tanqueId': null,
      'verificado': true,
    });
    final [listo] = proyectar([dia()], [video], fotos);
    expect(fotosObligatoriasPendientes(listo), 0);
    expect(motivoNoCulminar(dia()), contains('fotos obligatorias'));
    expect(sePuedeEnviarInforme(dia(), '2026-12-23'), isFalse);
    expect(motivoNoCulminar(listo), contains('Envía el informe'));
    expect(sePuedeEnviarInforme(listo, '2026-12-23'), isTrue);
    expect(resumenFotos(listo), '3 de 4 · obligatorias completas');
    expect(siguienteFoto(listo)!.descripcion, 'Otros hallazgos');

    // REQ-151: enviado, espera; con el OK dado por teléfono, o en el sistema, se cierra.
    final envio = operacionDePrueba('e', TipoOperacion.enviarInforme);
    final [enviado] = proyectar([listo], [envio], const []);
    expect(motivoNoCulminar(enviado), contains('Espera el OK'));
    expect(sePuedeEnviarInforme(enviado, '2026-12-23'), isFalse);
    final ok = operacionDePrueba('o', TipoOperacion.okInterno, datos: {'analista': 'Ana Demo'});
    final [sinSenal] = proyectar([listo], [envio, ok], const []);
    expect((motivoNoCulminar(sinSenal), sinSenal.envio!.okInternoDe), (null, 'Ana Demo'));
    DiaServicio con(Map<String, dynamic> informe) =>
        diaDePrueba(estado: EstadoDia.enCurso, informe: informe);
    expect(motivoNoCulminar(con(envioDePrueba('APROBADO'))), isNull);
    expect(sePuedeCorregir(con(envioDePrueba('APROBADO')), '2026-12-23'), isFalse);

    // Devuelto: el OK por teléfono ya no vale, se corrige y se envía otra vez.
    final devuelto = con(envioDePrueba('DEVUELTO', nota: 'Falta la placa', okInternoDe: 'Ana'));
    expect(motivoNoCulminar(devuelto), contains('Corrige el informe'));
    final [otraVez] = proyectar([devuelto], [envio], const []);
    expect((otraVez.envio!.esperaOk, otraVez.envio!.nota), (true, null));
  });

  test('la lista es del servicio: vale en todos sus días y solo se exige en el último', () {
    final dias = [dia(total: 2), dia(id: 2, numero: 2, total: 2)];
    final proyectados = proyectar(dias, const [], [fotoDePrueba('a', 1)]);
    expect(proyectados.map((d) => d.casilleros.first.fotos), [1, 1]);
    expect(motivoNoCulminar(proyectados[0]), isNull, reason: 'el día 1 se cierra sin las fotos');
    expect(motivoNoCulminar(proyectados[1]), isNotNull);
    // Una foto de otro servicio no cuenta.
    final [ajeno] = proyectar([dia()], const [], [fotoDePrueba('z', 1, servicioId: 99)]);
    expect(ajeno.casilleros.first.fotos, 0);
  });

  test('las fotos que subió la oficina, sin antes ni después, también completan', () {
    final casilleros = casillerosDePrueba();
    casilleros[1] = {
      ...casilleros[1],
      'tomas': [tomaDePrueba(null), tomaDePrueba(null, adjuntoId: 2)],
    };
    final valvula = diaDePrueba(fotos: casilleros).casilleros[1];
    expect(valvula.completo, isTrue);
  });

  test('distancia a la instalación', () {
    expect(distanciaMetros(-12.05, -77.04, -12.05, -77.04), 0);
    // Una milésima de grado de latitud son unos 111 m.
    expect(distanciaMetros(-12.05, -77.04, -12.051, -77.04), closeTo(111, 1));
    expect(textoDistancia(18.4), 'A 18 m');
    expect(textoDistancia(2440), 'A 2.4 km');
    expect(textoPeso(9856614), '9.4 MB');
  });

  test('el sello graba fecha, hora, GPS e instalación, y reduce la foto', () {
    final lineas = lineasDeSello(
      momento: DateTime(2026, 12, 23, 9, 32, 8),
      instalacion: 'Panadería Ñandú Ficticia ',
      numero: '90000010',
      latitud: -12.0931,
      longitud: -77.0045,
      precision: 6.2,
    );
    expect(lineas, [
      '23/12/2026 09:32:08',
      '-12.09310, -77.00450 (+/-6 m)',
      'Panadería Ñandú Ficticia - 90000010',
    ]);
    expect(
      lineasDeSello(momento: DateTime(2026), instalacion: 'A', numero: '1')[1],
      'Sin GPS',
    );

    final original = img.Image(width: 2400, height: 1800);
    img.fill(original, color: img.ColorRgb8(200, 200, 200));
    final sellada = img.decodeJpg(
      sellarFoto((bytes: img.encodeJpg(original), lineas: lineas)).bytes,
    )!;
    expect((sellada.width, sellada.height), (1600, 1200));
    final franja = sellada.getPixel(1500, 1190);
    expect(franja.r, lessThan(120), reason: 'la franja del sello oscurece el pie de la foto');
    expect(sellada.getPixel(800, 100).r, greaterThan(180));

    // La tilde se dibuja sobre la letra, y un nombre largo ocupa más renglones en vez de cortarse.
    int claros(String texto, {int ancho = 900}) {
      final foto = img.Image(width: ancho, height: 700);
      final lista = img.decodeJpg(sellarFoto((bytes: img.encodeJpg(foto), lineas: [texto])).bytes)!;
      return lista.where((p) => p.r > 200).length;
    }

    expect(claros('PERÚ'), greaterThan(claros('PERU')));
    expect(claros('ÑANDÚ'), greaterThan(claros('NANDU')));
    final largo = List.filled(12, 'INSTALACION').join(' ');
    expect(claros(largo, ancho: 500), greaterThan(claros('INSTALACION', ancho: 500) * 10));

    // Lo que no es una imagen vuelve intacto: la foto no se pierde por el sello.
    final basura = Uint8List.fromList([1, 2, 3]);
    expect(sellarFoto((bytes: basura, lineas: lineas)).bytes, basura);
  });

  test('REQ-150: avisa si la foto salió movida o desenfocada, no si la escena es lisa', () {
    // Una escena con bordes, sombras suaves y el ruido propio de una cámara.
    img.Image escena(int semilla) {
      final azar = math.Random(semilla);
      final foto = img.Image(width: 1200, height: 900);
      for (final p in foto) {
        p.r = p.g = p.b = 90 + 60 * p.y / 900;
      }
      for (var i = 0; i < 40; i++) {
        final x = azar.nextInt(1000);
        final y = azar.nextInt(750);
        final tono = azar.nextInt(255);
        img.fillRect(
          foto,
          x1: x,
          y1: y,
          x2: x + 20 + azar.nextInt(180),
          y2: y + 20 + azar.nextInt(130),
          color: img.ColorRgb8(tono, tono, tono),
        );
      }
      return foto;
    }

    img.Image conRuido(img.Image foto) {
      final azar = math.Random(7);
      for (final p in foto) {
        final v = (p.r + azar.nextInt(5) - 2).clamp(0, 255);
        p.r = p.g = p.b = v;
      }
      return foto;
    }

    img.Image movida(img.Image foto, int pasos) {
      final copia = img.Image.from(foto);
      for (final p in copia) {
        var suma = 0.0;
        for (var i = 0; i < pasos; i++) {
          suma += foto.getPixel((p.x + i).clamp(0, foto.width - 1), p.y).r;
        }
        p.r = p.g = p.b = suma / pasos;
      }
      return copia;
    }

    bool borrosa(img.Image foto) =>
        sellarFoto((bytes: img.encodeJpg(foto, quality: 90), lineas: ['x'])).borrosa;

    for (final semilla in [1, 2, 3]) {
      final nitida = escena(semilla);
      expect(borrosa(conRuido(img.Image.from(nitida))), isFalse, reason: 'nítida $semilla');
      expect(borrosa(conRuido(img.gaussianBlur(img.Image.from(nitida), radius: 8))), isTrue,
          reason: 'desenfocada $semilla');
      expect(borrosa(conRuido(movida(nitida, 18))), isTrue, reason: 'movida $semilla');
    }
    final lisa = img.Image(width: 1200, height: 900);
    img.fill(lisa, color: img.ColorRgb8(200, 200, 200));
    expect(borrosa(conRuido(lisa)), isFalse);
  });
}
