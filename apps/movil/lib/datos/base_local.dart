import 'dart:convert';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../modelos.dart';
import 'almacen.dart';

/// [Almacen] en SQLite, dentro del almacenamiento privado de la app.
class BaseLocal implements Almacen {
  BaseLocal._(this._db);

  final Database _db;

  /// Con [aparte] abre su propia conexión: la usa la tarea de fondo, que puede coincidir con la
  /// app abierta y no debe cerrarle la suya.
  static Future<BaseLocal> abrir({bool aparte = false}) async {
    final ruta = p.join(await getDatabasesPath(), 'citec_campo.db');
    final db = await openDatabase(
      ruta,
      version: 4,
      singleInstance: !aparte,
      onConfigure: (db) async {
        // La tarea de fondo usa otra conexión: con WAL se lee mientras la otra escribe, y si las
        // dos escriben, una espera en vez de fallar.
        await db.rawQuery('PRAGMA journal_mode=WAL');
        await db.rawQuery('PRAGMA busy_timeout=15000');
      },
      onUpgrade: (db, anterior, _) async {
        if (anterior < 2) {
          await db.execute(_tablaFoto);
          return;
        }
        if (anterior < 3) {
          await db.execute("ALTER TABLE foto ADD COLUMN destino TEXT NOT NULL DEFAULT 'CASILLERO'");
          await db.execute('ALTER TABLE foto ADD COLUMN referencia TEXT');
        }
        if (anterior < 4) {
          await db.execute('ALTER TABLE foto ADD COLUMN descripcion TEXT');
          await db.execute('ALTER TABLE foto ADD COLUMN reemplaza_a TEXT');
        }
      },
      onCreate: (db, _) async {
        await db.execute(_tablaFoto);
        await db.execute('CREATE TABLE dia (id INTEGER PRIMARY KEY, json TEXT NOT NULL)');
        await db.execute('''
          CREATE TABLE operacion (
            orden INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL UNIQUE,
            tipo TEXT NOT NULL,
            servicio_id INTEGER NOT NULL,
            dia_id INTEGER NOT NULL,
            ocurrido_en TEXT NOT NULL,
            latitud REAL,
            longitud REAL,
            datos TEXT NOT NULL,
            estado TEXT NOT NULL,
            error TEXT
          )''');
        await db.execute('CREATE TABLE dato (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)');
      },
    );
    return BaseLocal._(db);
  }

  Future<void> cerrar() => _db.close();

  static const _tablaFoto = '''
    CREATE TABLE foto (
      orden INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      servicio_id INTEGER NOT NULL,
      dia_id INTEGER NOT NULL,
      plantilla_item_id INTEGER NOT NULL,
      tanque_id INTEGER,
      momento TEXT,
      ruta TEXT NOT NULL,
      tomada_en TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      latitud REAL,
      longitud REAL,
      estado TEXT NOT NULL,
      error TEXT,
      destino TEXT NOT NULL DEFAULT 'CASILLERO',
      referencia TEXT,
      descripcion TEXT,
      reemplaza_a TEXT
    )''';

  @override
  Future<List<FotoLocal>> fotos() async {
    final filas = await _db.query('foto', orderBy: 'orden ASC');
    return [
      for (final f in filas)
        FotoLocal(
          id: f['id'] as String,
          servicioId: f['servicio_id'] as int,
          diaId: f['dia_id'] as int,
          plantillaItemId: f['plantilla_item_id'] as int,
          tanqueId: f['tanque_id'] as int?,
          momento: f['momento'] as String?,
          ruta: f['ruta'] as String,
          tomadaEn: DateTime.parse(f['tomada_en'] as String),
          bytes: f['bytes'] as int,
          latitud: f['latitud'] as double?,
          longitud: f['longitud'] as double?,
          estado: f['estado'] as String,
          error: f['error'] as String?,
          destino: f['destino'] as String,
          referencia: f['referencia'] as String?,
          descripcion: f['descripcion'] as String?,
          reemplazaA: f['reemplaza_a'] as String?,
        ),
    ];
  }

  @override
  Future<void> agregarFoto(FotoLocal f) => _db.insert('foto', {
        'id': f.id,
        'servicio_id': f.servicioId,
        'dia_id': f.diaId,
        'plantilla_item_id': f.plantillaItemId,
        'tanque_id': f.tanqueId,
        'momento': f.momento,
        'ruta': f.ruta,
        'tomada_en': f.tomadaEn.toUtc().toIso8601String(),
        'bytes': f.bytes,
        'latitud': f.latitud,
        'longitud': f.longitud,
        'estado': f.estado,
        'error': f.error,
        'destino': f.destino,
        'referencia': f.referencia,
        'descripcion': f.descripcion,
        'reemplaza_a': f.reemplazaA,
      });

  @override
  Future<void> marcarFotoRechazada(String id, String error) => _db.update(
        'foto',
        {'estado': EstadoOperacion.rechazada, 'error': error},
        where: 'id = ?',
        whereArgs: [id],
      );

  @override
  Future<void> describirFoto(String id, String? descripcion) =>
      _db.update('foto', {'descripcion': descripcion}, where: 'id = ?', whereArgs: [id]);

  @override
  Future<void> quitarFoto(String id) => _db.delete('foto', where: 'id = ?', whereArgs: [id]);

  @override
  Future<List<DiaServicio>> dias() async {
    final filas = await _db.query('dia');
    return [for (final f in filas) DiaServicio.deTexto(f['json'] as String)];
  }

  @override
  Future<void> reemplazarDias(List<DiaServicio> dias) => _db.transaction((tx) async {
        await tx.delete('dia');
        for (final dia in dias) {
          await tx.insert('dia', {'id': dia.id, 'json': dia.aTexto()});
        }
      });

  @override
  Future<void> guardarDia(DiaServicio dia) => _db.insert(
        'dia',
        {'id': dia.id, 'json': dia.aTexto()},
        conflictAlgorithm: ConflictAlgorithm.replace,
      );

  @override
  Future<List<Operacion>> operaciones() async {
    final filas = await _db.query('operacion', orderBy: 'orden ASC');
    return [
      for (final f in filas)
        Operacion(
          id: f['id'] as String,
          tipo: f['tipo'] as String,
          servicioId: f['servicio_id'] as int,
          diaId: f['dia_id'] as int,
          ocurridoEn: DateTime.parse(f['ocurrido_en'] as String),
          latitud: f['latitud'] as double?,
          longitud: f['longitud'] as double?,
          datos: jsonDecode(f['datos'] as String) as Map<String, dynamic>,
          estado: f['estado'] as String,
          error: f['error'] as String?,
        ),
    ];
  }

  @override
  Future<void> agregarOperacion(Operacion o) => _db.insert('operacion', {
        'id': o.id,
        'tipo': o.tipo,
        'servicio_id': o.servicioId,
        'dia_id': o.diaId,
        'ocurrido_en': o.ocurridoEn.toUtc().toIso8601String(),
        'latitud': o.latitud,
        'longitud': o.longitud,
        'datos': jsonEncode(o.datos),
        'estado': o.estado,
        'error': o.error,
      });

  @override
  Future<void> marcarRechazada(String id, String error) => _db.update(
        'operacion',
        {'estado': EstadoOperacion.rechazada, 'error': error},
        where: 'id = ?',
        whereArgs: [id],
      );

  @override
  Future<void> quitarOperacion(String id) =>
      _db.delete('operacion', where: 'id = ?', whereArgs: [id]);

  @override
  Future<String?> dato(String clave) async {
    final filas = await _db.query('dato', where: 'clave = ?', whereArgs: [clave]);
    return filas.isEmpty ? null : filas.first['valor'] as String;
  }

  @override
  Future<void> ponerDato(String clave, String valor) => _db.insert(
        'dato',
        {'clave': clave, 'valor': valor},
        conflictAlgorithm: ConflictAlgorithm.replace,
      );

  @override
  Future<void> vaciar() => _db.transaction((tx) async {
        await tx.delete('dia');
        await tx.delete('operacion');
        await tx.delete('foto');
        await tx.delete('dato');
      });
}
