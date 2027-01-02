import '../modelos.dart';

/// Datos guardados en el teléfono: los días que bajaron del servidor y la cola de operaciones.
///
/// La pantalla siempre lee de aquí, con o sin señal. Hay una versión en SQLite para la app
/// ([BaseLocal]) y otra en memoria para las pruebas ([AlmacenEnMemoria]).
abstract interface class Almacen {
  Future<List<DiaServicio>> dias();

  /// Sustituye todo lo descargado por lo que acaba de bajar.
  Future<void> reemplazarDias(List<DiaServicio> dias);

  Future<void> guardarDia(DiaServicio dia);

  /// Cola de operaciones en el orden en que se hicieron.
  Future<List<Operacion>> operaciones();

  Future<void> agregarOperacion(Operacion operacion);

  Future<void> marcarRechazada(String id, String error);

  Future<void> quitarOperacion(String id);

  /// Fotos por subir (o rechazadas), en el orden en que se tomaron.
  Future<List<FotoLocal>> fotos();

  Future<void> agregarFoto(FotoLocal foto);

  Future<void> marcarFotoRechazada(String id, String error);

  /// Cambia lo escrito en una foto que todavía no se envía.
  Future<void> describirFoto(String id, String? descripcion);

  Future<void> quitarFoto(String id);

  Future<String?> dato(String clave);

  Future<void> ponerDato(String clave, String valor);

  /// Borra todo (al cerrar sesión).
  Future<void> vaciar();
}

class AlmacenEnMemoria implements Almacen {
  final _dias = <int, DiaServicio>{};
  final _operaciones = <Operacion>[];
  final _fotos = <FotoLocal>[];
  final _datos = <String, String>{};

  @override
  Future<List<DiaServicio>> dias() async => _dias.values.toList();

  @override
  Future<void> reemplazarDias(List<DiaServicio> dias) async {
    _dias
      ..clear()
      ..addEntries(dias.map((d) => MapEntry(d.id, d)));
  }

  @override
  Future<void> guardarDia(DiaServicio dia) async => _dias[dia.id] = dia;

  @override
  Future<List<Operacion>> operaciones() async => List.of(_operaciones);

  @override
  Future<void> agregarOperacion(Operacion operacion) async => _operaciones.add(operacion);

  @override
  Future<void> marcarRechazada(String id, String error) async {
    final i = _operaciones.indexWhere((o) => o.id == id);
    if (i >= 0) {
      _operaciones[i] = _operaciones[i].con(estado: EstadoOperacion.rechazada, error: error);
    }
  }

  @override
  Future<void> quitarOperacion(String id) async => _operaciones.removeWhere((o) => o.id == id);

  @override
  Future<List<FotoLocal>> fotos() async => List.of(_fotos);

  @override
  Future<void> agregarFoto(FotoLocal foto) async => _fotos.add(foto);

  @override
  Future<void> marcarFotoRechazada(String id, String error) async {
    final i = _fotos.indexWhere((f) => f.id == id);
    if (i >= 0) _fotos[i] = _fotos[i].con(estado: EstadoOperacion.rechazada, error: error);
  }

  @override
  Future<void> describirFoto(String id, String? descripcion) async {
    final i = _fotos.indexWhere((f) => f.id == id);
    if (i >= 0) _fotos[i] = _fotos[i].conDescripcion(descripcion);
  }

  @override
  Future<void> quitarFoto(String id) async => _fotos.removeWhere((f) => f.id == id);

  @override
  Future<String?> dato(String clave) async => _datos[clave];

  @override
  Future<void> ponerDato(String clave, String valor) async => _datos[clave] = valor;

  @override
  Future<void> vaciar() async {
    _dias.clear();
    _operaciones.clear();
    _fotos.clear();
    _datos.clear();
  }
}
