import 'dart:convert';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../modelos.dart';
import 'almacen.dart';

/// [Almacen] en SQLite, dentro del almacenamiento privado de la app.
class BaseLocal implements Almacen {
  BaseLocal._(this._db);

  final Database _db;

  static Future<BaseLocal> abrir() async {
    final ruta = p.join(await getDatabasesPath(), 'citec_campo.db');
    final db = await openDatabase(
      ruta,
      version: 1,
      onCreate: (db, _) async {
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
        await tx.delete('dato');
      });
}
