import 'package:citec_campo/logica/avisos.dart';
import 'package:citec_campo/modelos.dart';
import 'package:flutter_test/flutter_test.dart';

import 'apoyo.dart';

void main() {
  final cuando = DateTime(2026, 12, 23, 9, 30);
  List<AvisoCampo> cambios(List<DiaServicio> antes, List<DiaServicio> ahora) =>
      avisosDeCambios(antes, ahora, hoy: '2026-12-23', cuando: cuando);

  test('un servicio que no estaba avisa como nuevo', () {
    final avisos = cambios([diaDePrueba()], [diaDePrueba(), diaDePrueba(id: 2, fecha: '2026-12-24')]);
    expect(avisos.single.tipo, AvisoCampo.nuevo);
    expect(avisos.single.diaId, 2);
    expect(avisos.single.texto, contains('24/12 08:00'));
  });

  test('cambiar la fecha o la hora avisa con el antes y el ahora', () {
    final avisos = cambios([diaDePrueba()], [diaDePrueba(horaInicio: '10:30')]);
    expect(avisos.single.tipo, AvisoCampo.cambio);
    expect(avisos.single.texto, contains('antes 23/12 08:00, ahora 23/12 10:30'));
  });

  test('un servicio por hacer que desaparece avisa que se retiró', () {
    final avisos = cambios([diaDePrueba(), diaDePrueba(id: 2, fecha: '2026-12-24')], [diaDePrueba()]);
    expect(avisos.single.tipo, AvisoCampo.retirado);
    expect(avisos.single.diaId, isNull);
  });

  test('lo ya iniciado, lo atrasado que sigue ahí y lo que no cambió no avisan', () {
    final antes = [diaDePrueba(), diaDePrueba(id: 3, estado: EstadoDia.ejecutado)];
    final atrasado = diaDePrueba(id: 2, fecha: '2026-12-20');
    expect(cambios(antes, [diaDePrueba(), atrasado]), isEmpty);
    expect(cambios([...antes, atrasado], [diaDePrueba(), atrasado]), isEmpty);
    expect(cambios(const [], [diaDePrueba(estado: EstadoDia.enCurso)]), isEmpty);
  });

  test('REQ-159: avisa cuando la oficina reprograma o retira un día atrasado', () {
    final atrasado = diaDePrueba(fecha: '2026-12-20');
    expect(cambios([atrasado], const []).single.tipo, AvisoCampo.retirado);
    final reprogramado = cambios([atrasado], [diaDePrueba(fecha: '2026-12-26')]).single;
    expect(reprogramado.tipo, AvisoCampo.cambio);
    expect(reprogramado.texto, contains('antes 20/12 08:00, ahora 26/12 08:00'));
  });

  test('avisa una sola vez lo que la oficina decidió sobre un adicional', () {
    List<DiaServicio> dias(String estado, [String? respuesta]) => [
          for (final id in [1, 2])
            diaDePrueba(id: id, numero: id, total: 2, estado: EstadoDia.enCurso, adicionales: [
              {
                'operacionId': 'a',
                'descripcion': 'Cambio de manguera',
                'cantidad': '1',
                'estado': estado,
                'respuesta': respuesta,
              },
            ]),
        ];
    final si = cambios(dias('PENDIENTE'), dias('AUTORIZADO')).single;
    expect(si.tipo, AvisoCampo.autorizado);
    expect(si.titulo, 'Adicional autorizado');
    final no = cambios(dias('PENDIENTE'), dias('RECHAZADO', 'Ya estaba cotizado')).single;
    expect(no.texto, contains('Ya estaba cotizado'));
    expect(cambios(dias('AUTORIZADO'), dias('AUTORIZADO')), isEmpty);
  });

  test('los avisos se guardan y se leen, con tope', () {
    final muchos = [
      for (var i = 0; i < maximoAvisos + 5; i++)
        AvisoCampo(id: '$i', tipo: AvisoCampo.nuevo, titulo: 't', texto: 'x', cuando: cuando),
    ];
    final leidos = avisosDeTexto(avisosATexto(muchos));
    expect(leidos, hasLength(maximoAvisos));
    expect(leidos.first.id, '0');
    expect(leidos.first.cuando, cuando);
    expect(avisosDeTexto('no es json'), isEmpty);
  });
}
