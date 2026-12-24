import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'datos/almacen.dart';
import 'datos/api.dart';
import 'logica/proyeccion.dart';
import 'logica/sincronizador.dart';
import 'modelos.dart';

/// En qué pantalla debe estar la app.
enum Fase { cargando, sinSesion, cambiarClave, lista }

/// Posición del teléfono al registrar una acción (si se pudo obtener).
typedef Posicion = ({double latitud, double longitud});

/// Estado de la app: la sesión, los días del líder (con lo pendiente ya aplicado encima) y la
/// sincronización. Las pantallas solo leen de aquí y llaman a sus acciones.
class EstadoApp extends ChangeNotifier {
  EstadoApp({
    required this.almacen,
    required this.api,
    Future<Posicion?> Function()? ubicar,
    DateTime Function()? ahora,
  })  : _ubicar = ubicar ?? (() async => null),
        _ahora = ahora ?? DateTime.now,
        _sincronizador = Sincronizador(almacen: almacen, api: api, ahora: ahora);

  final Almacen almacen;
  final ApiCampo api;
  final Future<Posicion?> Function() _ubicar;
  final DateTime Function() _ahora;
  final Sincronizador _sincronizador;
  static const _uuid = Uuid();

  Fase fase = Fase.cargando;
  String persona = '';
  List<DiaServicio> dias = const [];
  List<Operacion> operaciones = const [];
  List<String> conceptosGasto = const [];
  DateTime? sincronizadoEn;
  bool sincronizando = false;

  /// El último intento no llegó al servidor.
  bool sinConexion = false;

  bool _otraVez = false;

  /// Fecha de hoy según el teléfono (`AAAA-MM-DD`), para agrupar la agenda.
  String get hoy {
    final a = _ahora();
    String dos(int n) => n.toString().padLeft(2, '0');
    return '${a.year}-${dos(a.month)}-${dos(a.day)}';
  }

  Agenda get agenda => armarAgenda(dias, hoy);

  int get porEnviar => operaciones.where((o) => o.pendiente).length;
  List<Operacion> get rechazadas => operaciones.where((o) => o.rechazada).toList();

  DiaServicio? dia(int id) => dias.where((d) => d.id == id).firstOrNull;

  List<Operacion> operacionesDe(int diaId) =>
      operaciones.where((o) => o.diaId == diaId).toList();

  bool gastoPorEnviar(GastoCampo gasto) =>
      operaciones.any((o) => o.pendiente && o.id == gasto.operacionId);

  // ───────────── Sesión ─────────────

  /// Al abrir la app: si hay sesión guardada se entra directo con los datos del teléfono, haya o
  /// no señal.
  Future<void> abrir() async {
    if (await api.haySesion()) {
      await _leer();
      fase = Fase.lista;
      notifyListeners();
      unawaited(sincronizar());
    } else {
      fase = Fase.sinSesion;
      notifyListeners();
    }
  }

  /// Lanza [ErrorApi] o [SinConexion] para que la pantalla muestre el motivo.
  Future<void> ingresar(String usuario, String clave) async {
    final sesion = await api.ingresar(usuario.trim(), clave);
    persona = sesion.nombre;
    await almacen.ponerDato(Dato.persona, persona);
    if (sesion.debeCambiarClave) {
      fase = Fase.cambiarClave;
      notifyListeners();
      return;
    }
    await _entrar();
  }

  Future<void> cambiarClave(String actual, String nueva) async {
    await api.cambiarClave(actual, nueva);
    await _entrar();
  }

  Future<void> _entrar() async {
    await _leer();
    fase = Fase.lista;
    notifyListeners();
    await sincronizar();
  }

  /// Cierra la sesión y borra los datos del teléfono. La pantalla solo lo permite si no queda
  /// nada por enviar.
  Future<void> salir() async {
    await api.salir();
    await almacen.vaciar();
    dias = const [];
    operaciones = const [];
    sincronizadoEn = null;
    sinConexion = false;
    fase = Fase.sinSesion;
    notifyListeners();
  }

  // ───────────── Sincronización ─────────────

  /// Envía lo pendiente y descarga lo programado. Si ya hay una sincronización en marcha, se
  /// repite al terminar (para no dejar sin enviar lo que se registró mientras tanto).
  Future<void> sincronizar() async {
    if (fase != Fase.lista) return;
    if (sincronizando) {
      _otraVez = true;
      return;
    }
    sincronizando = true;
    notifyListeners();
    try {
      do {
        _otraVez = false;
        final resultado = await _sincronizador.sincronizar();
        sinConexion = resultado == ResultadoSync.sinConexion;
        await _leer();
        if (resultado == ResultadoSync.sesionVencida) {
          // Lo pendiente queda guardado: se envía cuando la persona vuelva a ingresar.
          fase = Fase.sinSesion;
          break;
        }
      } while (_otraVez);
    } finally {
      sincronizando = false;
      notifyListeners();
    }
  }

  Future<void> _leer() async {
    final guardadas = await almacen.operaciones();
    final base = await almacen.dias();
    operaciones = guardadas;
    dias = proyectar(base, guardadas);
    persona = await almacen.dato(Dato.persona) ?? persona;
    final conceptos = await almacen.dato(Dato.conceptosGasto);
    conceptosGasto = conceptos == null || conceptos.isEmpty ? const [] : conceptos.split('\n');
    final ultima = await almacen.dato(Dato.sincronizadoEn);
    sincronizadoEn = ultima == null ? null : DateTime.tryParse(ultima)?.toLocal();
  }

  // ───────────── Acciones del líder ─────────────

  Future<void> iniciarDia(DiaServicio dia) => _registrar(dia, TipoOperacion.iniciar);

  Future<void> cerrarDia(DiaServicio dia, {String? realizado}) => _registrar(
        dia,
        TipoOperacion.cerrarDia,
        datos: {'realizado': ?_limpio(realizado)},
      );

  /// [monto] ya validado con `normalizarMonto` («45.50»).
  Future<void> registrarGasto(
    DiaServicio dia, {
    required String concepto,
    String? detalle,
    required String monto,
    String moneda = 'PEN',
  }) =>
      _registrar(dia, TipoOperacion.gasto, datos: {
        'concepto': concepto.trim(),
        'detalle': ?_limpio(detalle),
        'monto': monto,
        'moneda': moneda,
      });

  /// Quita de la cola una operación que el servidor rechazó (el líder ya la leyó).
  Future<void> descartar(Operacion operacion) async {
    await almacen.quitarOperacion(operacion.id);
    await _leer();
    notifyListeners();
  }

  /// Guarda la acción en el teléfono (queda hecha aunque no haya señal) y trata de enviarla.
  Future<void> _registrar(
    DiaServicio dia,
    String tipo, {
    Map<String, dynamic> datos = const {},
  }) async {
    final momento = _ahora();
    Posicion? posicion;
    try {
      posicion = await _ubicar();
    } on Object {
      // El GPS es un dato de apoyo: sin él la acción se registra igual.
    }
    await almacen.agregarOperacion(Operacion(
      id: _uuid.v4(),
      tipo: tipo,
      servicioId: dia.servicioId,
      diaId: dia.id,
      ocurridoEn: momento,
      latitud: posicion?.latitud,
      longitud: posicion?.longitud,
      datos: datos,
    ));
    await _leer();
    notifyListeners();
    unawaited(sincronizar());
  }

  static String? _limpio(String? texto) {
    final limpio = texto?.trim() ?? '';
    return limpio.isEmpty ? null : limpio;
  }
}
