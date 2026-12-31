import 'dart:async';

import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../datos/api.dart';
import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';
import 'detalle.dart';
import 'hoy.dart';

/// Lo que el técnico ya hizo, del más reciente al más antiguo. Los últimos 15 días están en el
/// teléfono y se ven sin señal; lo anterior se pide al servidor.
class VistaHistorial extends StatefulWidget {
  const VistaHistorial({super.key, required this.alVerEnvios});

  final VoidCallback alVerEnvios;

  @override
  State<VistaHistorial> createState() => _VistaHistorialState();
}

class _VistaHistorialState extends State<VistaHistorial> {
  final _busqueda = TextEditingController();
  Timer? _espera;

  /// Lo que respondió el servidor para la búsqueda actual, página por página.
  List<FilaHistorial> _traidas = const [];
  int _pagina = 0;
  int _total = 0;
  bool _cargando = false;
  String? _error;

  /// Cada búsqueda invalida las respuestas de la anterior.
  int _vuelta = 0;
  int? _abriendo;

  String get _q => _busqueda.text.trim();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_buscar()));
  }

  @override
  void dispose() {
    _espera?.cancel();
    _busqueda.dispose();
    super.dispose();
  }

  void _alEscribir(String _) {
    _espera?.cancel();
    _espera = Timer(const Duration(milliseconds: 400), () => unawaited(_buscar()));
    // Lo del teléfono se filtra al instante, sin esperar al servidor.
    setState(() {});
  }

  Future<void> _buscar() async {
    _vuelta++;
    _traidas = const [];
    _pagina = 0;
    _total = 0;
    await _traerMas();
  }

  Future<void> _traerMas() async {
    if (!mounted) return;
    final vuelta = _vuelta;
    setState(() {
      _cargando = true;
      _error = null;
    });
    String? error;
    PaginaHistorial? pagina;
    try {
      pagina = await Alcance.leer(context).buscarHistorial(q: _q, pagina: _pagina + 1);
    } on ErrorApi catch (e) {
      error = e.mensaje;
    } on Exception {
      error = 'Sin señal: aquí ves los últimos 15 días. Lo anterior aparece con conexión.';
    }
    if (!mounted || vuelta != _vuelta) return;
    setState(() {
      _cargando = false;
      _error = error;
      if (pagina != null) {
        _pagina = pagina.pagina;
        _total = pagina.total;
        _traidas = [..._traidas, ...pagina.filas];
      }
    });
  }

  Future<void> _abrir(FilaHistorial fila) async {
    if (_abriendo != null) return;
    final navegador = Navigator.of(context);
    setState(() => _abriendo = fila.id);
    try {
      await Alcance.leer(context).abrirDelHistorial(fila.id);
    } on ErrorApi catch (e) {
      if (mounted) avisar(context, e.mensaje);
      return;
    } on Exception {
      if (mounted) avisar(context, 'Sin señal. Ese día ya no está en el teléfono.');
      return;
    } finally {
      if (mounted) setState(() => _abriendo = null);
    }
    unawaited(navegador.push(
      MaterialPageRoute<void>(builder: (_) => PantallaDetalle(diaId: fila.id)),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final filas = juntarHistorial(estado.agenda.hechos, _traidas, _q);
    final porMes = <String, List<FilaHistorial>>{};
    for (final fila in filas) {
      porMes.putIfAbsent(fila.fecha.substring(0, 7), () => []).add(fila);
    }
    final hayMas = _traidas.length < _total;

    return Column(children: [
      const Cabecera(
        titulo: 'Historial',
        conLogo: true,
        apoyo: 'Los servicios que ya hiciste',
        acciones: [BotonCuenta()],
      ),
      FranjaSync(alTocar: widget.alVerEnvios),
      Expanded(
        child: RefreshIndicator(
          onRefresh: () async {
            await estado.sincronizar();
            await _buscar();
          },
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                child: TextField(
                  controller: _busqueda,
                  textInputAction: TextInputAction.search,
                  onChanged: _alEscribir,
                  decoration: InputDecoration(
                    labelText: 'Buscar',
                    helperText: 'Por cliente, instalación, acta o trabajo',
                    prefixIcon: const Icon(Icons.search_rounded),
                    suffixIcon: _busqueda.text.isEmpty
                        ? null
                        : IconButton(
                            tooltip: 'Borrar la búsqueda',
                            icon: const Icon(Icons.close_rounded),
                            onPressed: () {
                              _busqueda.clear();
                              _alEscribir('');
                            },
                          ),
                  ),
                ),
              ),
              for (final MapEntry(key: mes, value: delMes) in porMes.entries) ...[
                Seccion(_nombreDelMes(mes)),
                for (final fila in delMes)
                  _Fila(
                    fila: fila,
                    abriendo: _abriendo == fila.id,
                    alTocar: () => unawaited(_abrir(fila)),
                  ),
              ],
              if (_cargando)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(
                    child: SizedBox.square(
                      dimension: 24,
                      child: CircularProgressIndicator(strokeWidth: 2.5),
                    ),
                  ),
                )
              else if (_error case final error?)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: Aviso.info(
                    texto: error,
                    accion: Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        style: TextButton.styleFrom(padding: EdgeInsets.zero),
                        onPressed: _traerMas,
                        child: const Text('Reintentar'),
                      ),
                    ),
                  ),
                )
              else if (filas.isEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(32, 40, 32, 24),
                  child: Text(
                    _q.isEmpty
                        ? 'Todavía no cierras ningún servicio. Cuando lo hagas, quedará aquí.'
                        : 'No hay servicios tuyos con «$_q».',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 15.5, height: 1.45, color: Marca.textoSuave),
                  ),
                )
              else if (hayMas)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: OutlinedButton(
                    onPressed: _traerMas,
                    child: const Text('Ver más antiguos'),
                  ),
                ),
            ],
          ),
        ),
      ),
    ]);
  }

  /// «Diciembre de 2026» a partir de `AAAA-MM`.
  static String _nombreDelMes(String mes) {
    final nombre = DateFormat("MMMM 'de' y", 'es').format(DateTime.parse('$mes-01'));
    return nombre[0].toUpperCase() + nombre.substring(1);
  }
}

/// Un día trabajado: la fecha en una columna y, al lado, qué se hizo, sus fotos y la respuesta.
class _Fila extends StatelessWidget {
  const _Fila({required this.fila, required this.abriendo, required this.alTocar});

  final FilaHistorial fila;
  final bool abriendo;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) {
    final fecha = DateTime.parse(fila.fecha);
    return InkWell(
      onTap: alTocar,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Marca.gris))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
            width: 54,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                DateFormat('dd/MM').format(fecha),
                style: TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w600,
                  color: Marca.texto,
                  fontFeatures: cifras,
                ),
              ),
              Text(
                DateFormat('EEE', 'es').format(fecha),
                style: TextStyle(fontSize: 12.5, color: Marca.textoTenue),
              ),
            ]),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                fila.cliente,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                  height: 1.3,
                  color: Marca.texto,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                [
                  [fila.actividad, ?fila.distrito].join(' · '),
                  'Instalación ${fila.numeroInstalacion}',
                ].join('\n'),
                style: TextStyle(fontSize: 14, height: 1.4, color: Marca.textoSuave),
              ),
              const SizedBox(height: 9),
              Wrap(spacing: 8, runSpacing: 6, children: [
                if (fila.total > 1) Etiqueta.gris('Día ${fila.numero} de ${fila.total}'),
                if (fila.fotos > 0)
                  Etiqueta.gris(
                    fila.fotos == 1 ? '1 foto' : '${fila.fotos} fotos',
                    icono: Icons.photo_outlined,
                  ),
                ?_respuesta(),
              ]),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: abriendo
                ? const SizedBox.square(
                    dimension: 20,
                    child: CircularProgressIndicator(strokeWidth: 2.5),
                  )
                : Icon(Icons.chevron_right_rounded, color: Marca.bordeCampo),
          ),
        ]),
      ),
    );
  }

  /// En qué quedó el informe de ese día. Vacío si se cerró desde la oficina, sin informe.
  Widget? _respuesta() => switch (fila.informe) {
        EnvioInforme.conOk => Etiqueta(
            texto: 'Con el OK',
            icono: Icons.check_rounded,
            fondo: Marca.exitoSuave,
            color: Marca.exito,
          ),
        EnvioInforme.enviado => const Etiqueta.aviso('Espera el OK'),
        EnvioInforme.porCorregir => const Etiqueta.aviso('Devuelto', icono: Icons.undo_rounded),
        _ => null,
      };
}
