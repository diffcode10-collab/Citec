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

  test('la agenda separa hoy, próximos y anteriores; lo que sigue en curso va en hoy', () {
    final agenda = armarAgenda([
      diaDePrueba(id: 1, fecha: '2026-12-23', horaInicio: '14:00'),
      diaDePrueba(id: 2, fecha: '2026-12-23', horaInicio: '08:00'),
      diaDePrueba(id: 3, fecha: '2026-12-25'),
      diaDePrueba(id: 4, fecha: '2026-12-21', estado: EstadoDia.ejecutado),
      diaDePrueba(id: 5, fecha: '2026-12-22', estado: EstadoDia.enCurso),
    ], '2026-12-23');
    expect(agenda.hoy.map((d) => d.id), [5, 2, 1]);
    expect(agenda.proximos.map((d) => d.id), [3]);
    expect(agenda.anteriores.map((d) => d.id), [4]);
  });

  test('la partida marcada y el adicional valen para todos los días del servicio', () {
    final dias = [
      diaDePrueba(total: 2, estado: EstadoDia.enCurso, trabajos: trabajosDePrueba()),
      diaDePrueba(id: 2, numero: 2, total: 2, trabajos: trabajosDePrueba()),
      diaDePrueba(id: 3, servicioId: 11, trabajos: trabajosDePrueba()),
    ];
    final ops = [
      operacionDePrueba('a', TipoOperacion.trabajo, datos: {'lineaId': 71, 'realizado': true}),
      operacionDePrueba('b', TipoOperacion.adicional,
          datos: {'descripcion': 'Cambio de manguera', 'cantidad': '3'}),
    ];
    final vista = proyectar(dias, ops);
    expect(vista.map(resumenTrabajos), [
      '1 de 2 partidas · 1 adicional',
      '1 de 2 partidas · 1 adicional',
      '0 de 2 partidas',
    ]);
    expect(vista.first.adicionales.single.estado, EstadoAdicional.pendiente);
    // Lo ya aplicado no se duplica si la operación sigue en la cola.
    expect(proyectar(vista, ops).first.adicionales, hasLength(1));
    // Se puede desmarcar.
    final desmarcado = proyectar(vista, [
      operacionDePrueba('c', TipoOperacion.trabajo, datos: {'lineaId': 71, 'realizado': false}),
    ]);
    expect(desmarcado.first.trabajos.every((t) => !t.realizado), isTrue);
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
