import 'package:citec_campo/logica/proyeccion.dart';
import 'package:citec_campo/modelos.dart';
import 'package:flutter_test/flutter_test.dart';

import 'apoyo.dart';

void main() {
  group('aplicarOperacion', () {
    test('iniciar pasa el día a en curso con la hora del teléfono', () {
      final momento = DateTime.utc(2026, 12, 23, 13, 5);
      final dia = aplicarOperacion(
        diaDePrueba(),
        operacionDePrueba('a', TipoOperacion.iniciar, ocurridoEn: momento),
      );
      expect(dia.estado, EstadoDia.enCurso);
      expect(dia.inicioReal!.toUtc(), momento);
    });

    test('cerrar solo aplica sobre un día en curso', () {
      final cierre = operacionDePrueba('c', TipoOperacion.cerrarDia, datos: {'realizado': 'Listo'});
      expect(aplicarOperacion(diaDePrueba(), cierre).estado, EstadoDia.programado);

      final cerrado = aplicarOperacion(diaDePrueba(estado: EstadoDia.enCurso), cierre);
      expect(cerrado.estado, EstadoDia.ejecutado);
      expect(cerrado.realizado, 'Listo');
    });

    test('el gasto se agrega una sola vez aunque la operación se aplique dos veces', () {
      final gasto = operacionDePrueba('g', TipoOperacion.gasto, datos: {
        'concepto': 'Peaje',
        'detalle': 'Ida',
        'monto': '12.50',
        'moneda': 'PEN',
      });
      var dia = aplicarOperacion(diaDePrueba(estado: EstadoDia.enCurso), gasto);
      dia = aplicarOperacion(dia, gasto);
      expect(dia.gastos, hasLength(1));
      expect(dia.gastos.single.descripcion, 'Peaje: Ida');
      expect(dia.gastos.single.montoConSimbolo, 'S/ 12.50');
    });

    test('no toca otros días', () {
      final otro = diaDePrueba(id: 2);
      expect(aplicarOperacion(otro, operacionDePrueba('a', TipoOperacion.iniciar)).estado,
          EstadoDia.programado);
    });
  });

  group('proyectar', () {
    test('aplica en orden lo pendiente e ignora lo rechazado', () {
      final dias = [diaDePrueba()];
      final ops = [
        operacionDePrueba('a', TipoOperacion.iniciar),
        operacionDePrueba('b', TipoOperacion.gasto, datos: {'concepto': 'Peaje', 'monto': '5.00'}),
        operacionDePrueba('c', TipoOperacion.cerrarDia)
            .con(estado: EstadoOperacion.rechazada, error: 'No'),
      ];
      final vista = proyectar(dias, ops).single;
      expect(vista.estado, EstadoDia.enCurso);
      expect(vista.gastos, hasLength(1));
      // La copia del servidor no cambia.
      expect(dias.single.estado, EstadoDia.programado);
    });

    test('levanta el bloqueo del día siguiente cuando el anterior se cierra sin señal', () {
      final dias = [
        diaDePrueba(id: 1, numero: 1, total: 2, estado: EstadoDia.enCurso),
        diaDePrueba(
          id: 2,
          numero: 2,
          total: 2,
          fecha: '2026-12-24',
          bloqueo: 'Primero se debe cerrar el día 1 de este servicio.',
          bloqueoCodigo: 'DIA_ANTERIOR',
        ),
      ];
      expect(proyectar(dias, const [])[1].bloqueo, isNotNull);

      final vista = proyectar(dias, [operacionDePrueba('c', TipoOperacion.cerrarDia)]);
      expect(vista[0].estado, EstadoDia.ejecutado);
      expect(vista[1].bloqueo, isNull);
      expect(motivoNoIniciar(vista[1], vista), isNull);
    });

    test('el bloqueo por prevalorización solo lo levanta el servidor', () {
      final dias = [diaDePrueba(bloqueo: 'Falta la prevalorización.', bloqueoCodigo: 'SIN_PRELIMINAR')];
      final vista = proyectar(dias, const []);
      expect(motivoNoIniciar(vista.single, vista), 'Falta la prevalorización.');
    });
  });

  test('no se inicia un día si otro del mismo servicio sigue en curso', () {
    final dias = [
      diaDePrueba(id: 1, numero: 1, total: 2, estado: EstadoDia.enCurso),
      diaDePrueba(id: 2, numero: 2, total: 2),
    ];
    expect(motivoNoIniciar(dias[1], dias), contains('día 1'));
  });

  test('la agenda separa hoy, próximos y hechos; lo que falta resolver va en hoy', () {
    final agenda = armarAgenda([
      diaDePrueba(id: 1, fecha: '2026-12-23', horaInicio: '14:00'),
      diaDePrueba(id: 2, fecha: '2026-12-23', horaInicio: '08:00'),
      diaDePrueba(id: 3, fecha: '2026-12-25'),
      diaDePrueba(id: 4, fecha: '2026-12-21', estado: EstadoDia.ejecutado),
      diaDePrueba(id: 5, fecha: '2026-12-22', estado: EstadoDia.enCurso),
      // REQ-159: atrasado, en curso antes de su fecha, y cerrados hoy o antes de su fecha.
      diaDePrueba(id: 6, fecha: '2026-11-20'),
      diaDePrueba(id: 7, fecha: '2026-12-24', estado: EstadoDia.enCurso),
      diaDePrueba(
        id: 8,
        fecha: '2026-12-10',
        estado: EstadoDia.ejecutado,
        finReal: DateTime(2026, 12, 23, 8).toUtc().toIso8601String(),
      ),
      diaDePrueba(id: 9, fecha: '2026-12-26', estado: EstadoDia.ejecutado),
    ], '2026-12-23');
    expect(agenda.hoy.map((d) => d.id), [6, 8, 5, 2, 1, 7]);
    expect(agenda.proximos.map((d) => d.id), [3]);
    expect(agenda.hechos.map((d) => d.id), [9, 4, 8]);
  });

  test('REQ-159: el historial junta lo del teléfono y lo del servidor sin repetir', () {
    FilaHistorial fila(int id, String fecha, {String cliente = 'Cliente demo'}) => FilaHistorial(
          id: id,
          numero: 1,
          total: 1,
          fecha: fecha,
          codigoActa: 'ACTA-$id',
          actividad: 'Mantenimiento',
          cliente: cliente,
          numeroInstalacion: '$id',
        );
    final telefono = [
      diaDePrueba(
        estado: EstadoDia.ejecutado,
        informe: envioDePrueba('APROBADO'),
        puntos: [
          {
            'operacionId': 'p',
            'descripcion': 'Trabajo demo',
            'tomas': [tomaDePrueba('a'), tomaDePrueba('b', diaId: 7), tomaDePrueba(null)],
          },
        ],
      ),
    ];
    final traidas = [fila(1, '2026-12-23', cliente: 'Versión vieja'), fila(2, '2026-10-01')];
    final todo = juntarHistorial(telefono, traidas, '');
    expect(todo.map((f) => f.id), [1, 2]);
    // Manda lo del teléfono, que ya tiene lo pendiente; solo cuenta las fotos de ese día.
    expect((todo.first.cliente, todo.first.fotos, todo.first.informe),
        ('Cliente ficticio 10', 1, 'APROBADO'));
    for (final (q, cuantos) in [('FICTICIO', 1), ('9000001', 1), ('acta-demo', 1), ('múdanza', 0)]) {
      expect(juntarHistorial(telefono, const [], q), hasLength(cuantos), reason: q);
    }
  });

  test('REQ-159: un día de hace más de 15 días se consulta, pero no se le agrega nada', () {
    final dia = diaDePrueba(estado: EstadoDia.ejecutado);
    expect(sePuedeInformar(dia, '2026-12-23'), isTrue);
    expect(sePuedeInformar(dia.comoConsulta(), '2026-12-23'), isFalse);
    expect(sePuedeCorregir(dia.comoConsulta(), '2026-12-23'), isFalse);
  });

  test('el trabajo agregado y el adicional valen para todos los días del servicio', () {
    final dias = [
      diaDePrueba(total: 2, estado: EstadoDia.enCurso),
      diaDePrueba(id: 2, numero: 2, total: 2),
      diaDePrueba(id: 3, servicioId: 11, fotos: casillerosDePrueba()),
    ];
    final ops = [
      operacionDePrueba('a', TipoOperacion.punto, datos: {'descripcion': 'Cambio de manguera'}),
      operacionDePrueba('b', TipoOperacion.adicional,
          datos: {'descripcion': 'Pintado demo', 'cantidad': '3'}),
    ];
    final fotos = [fotoDePrueba('f', 0, punto: 'a', momento: Momento.antes, descripcion: 'Rota')];
    final vista = proyectar(dias, ops, fotos);
    expect(vista.map(resumenInforme), [
      '1 trabajo agregado',
      '1 trabajo agregado',
      '0 de 4 · faltan 3 obligatorias',
    ]);
    expect(vista.map(resumenAdicionales), ['1 informado', '1 informado', 'Ninguno informado']);
    final punto = vista.first.puntos.single;
    expect((punto.descripcion, punto.completo), ('Cambio de manguera', true));
    expect((punto.tomas.single.momento, punto.tomas.single.descripcion), (Momento.antes, 'Rota'));
    // Lo ya aplicado no se duplica si sigue en la cola.
    final otra = proyectar(vista, ops, fotos).first;
    expect((otra.adicionales.length, otra.puntos.length, otra.puntos.single.fotos), (1, 1, 1));
    // Se corrige lo escrito en el trabajo y en la foto.
    final corregida = proyectar(vista, [
      operacionDePrueba('c', TipoOperacion.describir,
          datos: {'trabajo': 'a', 'descripcion': 'Cambio de dos mangueras'}),
      operacionDePrueba('d', TipoOperacion.describir, datos: {'foto': 'f', 'descripcion': null}),
    ]).last;
    expect(corregida.puntos, isEmpty, reason: 'el servicio 11 no tiene ese trabajo');
    final primero = proyectar(vista, [
      operacionDePrueba('c', TipoOperacion.describir,
          datos: {'trabajo': 'a', 'descripcion': 'Cambio de dos mangueras'}),
      operacionDePrueba('d', TipoOperacion.describir, datos: {'foto': 'f', 'descripcion': null}),
    ]).first.puntos.single;
    expect((primero.descripcion, primero.tomas.single.descripcion),
        ('Cambio de dos mangueras', null));
  });

  test('una foto vuelta a tomar ocupa el lugar de la anterior', () {
    final casilleros = casillerosDePrueba();
    casilleros[0] = {
      ...casilleros[0],
      'tomas': [tomaDePrueba('a', texto: 'Borrosa'), tomaDePrueba('b', adjuntoId: 2)],
    };
    final dia = diaDePrueba(estado: EstadoDia.enCurso, fotos: casilleros);
    final vista = proyectar([dia], const [], [
      fotoDePrueba('c', 1, reemplazaA: 'a', descripcion: 'Nítida'),
    ]).single;
    final tomas = vista.casilleros.first.tomas;
    expect(tomas.map((t) => t.id), ['c', 'b']);
    expect(tomas.first.descripcion, 'Nítida');
    expect(tomas.first.adjuntoId, isNull, reason: 'todavía no llega al servidor');
  });

  test('REQ-158: lo que tiene el OK queda como está; lo que se agrega después se puede corregir', () {
    final dia = diaDePrueba(id: 2, numero: 2, total: 2, estado: EstadoDia.enCurso, puntos: [
      {
        'operacionId': 'p1',
        'descripcion': 'Cambio de manguera demo',
        'aprobado': true,
        'tomas': [tomaDePrueba('f1', aprobado: true), tomaDePrueba(null, adjuntoId: 2)],
      },
    ]);
    final vista = proyectar([dia], const [], [fotoDePrueba('f2', 0, punto: 'p1', diaId: 2)]).single;
    final punto = DiaServicio.deTexto(vista.aTexto()).puntos.single;
    expect(punto.aprobado, isTrue);
    expect(punto.tomas.map((t) => (t.diaId, t.sePuedeCambiar)), [
      (1, false),
      (null, false),
      (2, true),
    ]);
  });

  test('un compañero llena el informe desde la fecha; el líder, después de iniciar', () {
    const hoy = '2026-12-23';
    expect(sePuedeInformar(diaDePrueba(), hoy), isFalse);
    expect(sePuedeInformar(diaDePrueba(estado: EstadoDia.enCurso), hoy), isTrue);
    expect(sePuedeInformar(diaDePrueba(soyLider: false), hoy), isTrue);
    expect(sePuedeInformar(diaDePrueba(soyLider: false, fecha: '2026-12-24'), hoy), isFalse);
  });

  test('cerrar sin ejecutar devuelve el día a programado, y se puede volver a iniciar', () {
    final dias = [diaDePrueba(estado: EstadoDia.enCurso, fotos: casillerosDePrueba())];
    final ops = [
      operacionDePrueba('i', TipoOperacion.incidente, datos: {'descripcion': 'Fuga demo'}),
      operacionDePrueba('r', TipoOperacion.reprogramar, datos: {'motivo': 'Sin acceso'}),
    ];
    final vista = proyectar(dias, ops).single;
    expect(vista.estado, EstadoDia.programado);
    expect(vista.inicioReal, isNull);
    expect(vista.sinEjecutar?.motivo, 'Sin acceso');
    expect(vista.sinEjecutar?.porReprogramar, isTrue);
    expect(resumenIncidentes(vista), '1 reportado');
    expect(motivoNoIniciar(vista, [vista]), isNull);

    final otraVez = proyectar(dias, [...ops, operacionDePrueba('s', TipoOperacion.iniciar)]).single;
    expect(otraVez.estado, EstadoDia.enCurso);
    expect(otraVez.sinEjecutar, isNull);
    // Un día que no está en curso no cambia.
    final cerrado = [diaDePrueba(estado: EstadoDia.ejecutado)];
    expect(proyectar(cerrado, [ops.last]).single.estado, EstadoDia.ejecutado);
  });

  test('normalizarCantidad quita los ceros de más y rechaza cero', () {
    expect(normalizarCantidad('3'), '3');
    expect(normalizarCantidad('10'), '10');
    expect(normalizarCantidad('2,50'), '2.5');
    expect(normalizarCantidad('100.00'), '100');
    expect(normalizarCantidad('0'), isNull);
    expect(normalizarCantidad(''), isNull);
  });

  test('totalGastos suma exacto por moneda', () {
    GastoCampo gasto(String monto, [String moneda = 'PEN']) =>
        GastoCampo(operacionId: monto, descripcion: 'x', monto: monto, moneda: moneda);
    expect(totalGastos(const []), isNull);
    expect(totalGastos([gasto('0.10'), gasto('0.20')]), 'S/ 0.30');
    expect(totalGastos([gasto('18.40'), gasto('25.10')]), 'S/ 43.50');
    expect(totalGastos([gasto('18.40'), gasto('10.00', 'USD')]), 'S/ 18.40 + US\$ 10.00');
  });

  test('normalizarMonto acepta coma o punto y rechaza cero y textos', () {
    expect(normalizarMonto('45'), '45.00');
    expect(normalizarMonto(' 45,5 '), '45.50');
    expect(normalizarMonto('0.05'), '0.05');
    expect(normalizarMonto('0'), isNull);
    expect(normalizarMonto('0,00'), isNull);
    expect(normalizarMonto('12.345'), isNull);
    expect(normalizarMonto('abc'), isNull);
    expect(normalizarMonto(''), isNull);
  });

  test('un punto suelto al final del monto no impide guardar', () {
    expect(normalizarMonto('15.'), '15.00');
    expect(normalizarMonto('15,'), '15.00');
    expect(normalizarMonto('.'), isNull);
  });
}
