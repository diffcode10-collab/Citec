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

  test('con todo lo obligatorio se puede culminar aunque falte la opcional', () {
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
    expect(motivoNoCulminar(listo), isNull);
    expect(resumenFotos(listo), '3 de 4 · obligatorias completas');
    expect(siguienteFoto(listo)!.descripcion, 'Otros hallazgos');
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
      sellarFoto((bytes: img.encodeJpg(original), lineas: lineas)),
    )!;
    expect((sellada.width, sellada.height), (1600, 1200));
    final franja = sellada.getPixel(1500, 1190);
    expect(franja.r, lessThan(120), reason: 'la franja del sello oscurece el pie de la foto');
    expect(sellada.getPixel(800, 100).r, greaterThan(180));

    // La tilde se dibuja sobre la letra, y un nombre largo ocupa más renglones en vez de cortarse.
    int claros(String texto, {int ancho = 900}) {
      final foto = img.Image(width: ancho, height: 700);
      final lista = img.decodeJpg(sellarFoto((bytes: img.encodeJpg(foto), lineas: [texto])))!;
      return lista.where((p) => p.r > 200).length;
    }

    expect(claros('PERÚ'), greaterThan(claros('PERU')));
    expect(claros('ÑANDÚ'), greaterThan(claros('NANDU')));
    final largo = List.filled(12, 'INSTALACION').join(' ');
    expect(claros(largo, ancho: 500), greaterThan(claros('INSTALACION', ancho: 500) * 10));

    // Lo que no es una imagen vuelve intacto: la foto no se pierde por el sello.
    final basura = Uint8List.fromList([1, 2, 3]);
    expect(sellarFoto((bytes: basura, lineas: lineas)), basura);
  });
}
