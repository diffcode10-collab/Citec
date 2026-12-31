import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';

/// En qué va el OK del analista: por enviar, en espera, aprobado o devuelto. Sin señal ofrece
/// registrar el OK que el analista dio por teléfono.
class EstadoDelEnvio extends StatelessWidget {
  const EstadoDelEnvio({super.key, required this.dia});

  final DiaServicio dia;

  @override
  Widget build(BuildContext context) {
    final envio = dia.envio;
    if (envio == null) return const SizedBox.shrink();
    final estado = Alcance.de(context);
    final cerrado = dia.estado == EstadoDia.ejecutado;
    final delDia = dia.total > 1 ? ' del día ${dia.numero}' : '';
    final Widget aviso;
    if (envio.devuelto) {
      aviso = Aviso(
        icono: Icons.undo_rounded,
        titulo: 'El analista devolvió el informe$delDia.',
        texto: [
          ?envio.nota,
          if (!dia.soloConsulta) 'Corrígelo y envíalo de nuevo.',
        ].join('\n'),
      );
    } else if (envio.aprobado) {
      aviso = Aviso.exito(
        titulo: 'Informe$delDia aprobado.',
        texto: '${envio.resueltoPor ?? 'El analista'} dio el OK'
            '${envio.resueltoEn == null ? '' : ' a las ${horaDe(envio.resueltoEn!)}'}.'
            '${cerrado ? '' : ' Ya se puede cerrar ${dia.nombreCorto}.'}',
      );
    } else if (envio.okInternoDe != null) {
      aviso = Aviso.exito(
        titulo: 'Validado internamente con ${envio.okInternoDe}.',
        texto: '${cerrado ? '' : 'Ya se puede cerrar ${dia.nombreCorto}. '}'
            'El analista lo confirmará en el sistema.',
      );
    } else {
      final enCola = estado.operacionesDe(dia.id).any(
            (o) => o.pendiente && o.tipo == TipoOperacion.enviarInforme,
          );
      aviso = Aviso.info(
        titulo: enCola ? 'El informe$delDia saldrá cuando haya señal.' : 'Informe$delDia enviado.',
        texto: [
          if (!cerrado) 'Para cerrar ${dia.nombreCorto} falta el OK del analista.',
          if (estado.sinConexion)
            'Sin señal, llama al analista. Si te da el OK, regístralo aquí.'
          else if (!enCola)
            'Te avisaremos cuando responda.',
        ].join(' '),
        accion: estado.sinConexion && !dia.soloConsulta
            ? Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  style: TextButton.styleFrom(padding: EdgeInsets.zero),
                  onPressed: () => _registrarOk(context, dia),
                  child: const Text('Registrar el OK del analista'),
                ),
              )
            : null,
      );
    }
    return Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 0), child: aviso);
  }

  static Future<void> _registrarOk(BuildContext context, DiaServicio dia) async {
    final estado = Alcance.leer(context);
    final analista = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Marca.superficie,
      builder: (_) => _HojaOk(analistas: dia.analistas),
    );
    if (analista != null) await estado.validarInternamente(dia, analista);
  }
}

/// Envía el informe, con una confirmación. Lo hace cualquiera de la cuadrilla.
class BotonEnviarInforme extends StatelessWidget {
  const BotonEnviarInforme({super.key, required this.dia});

  final DiaServicio dia;

  Future<void> _enviar(BuildContext context) async {
    final estado = Alcance.leer(context);
    final confirma = await showDialog<bool>(
      context: context,
      builder: (dialogo) => AlertDialog(
        title: Text(dia.total > 1 ? '¿Enviar el informe del día ${dia.numero}?' : '¿Enviar el informe?'),
        content: Text(
          'El analista revisará lo que se hizo y dará el OK para cerrar ${dia.nombreCorto}.\n\n'
          '${dia.esUltimoDia ? resumenInforme(dia) : _fotosDelDia(dia)}',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogo, false),
            child: const Text('Todavía no'),
          ),
          TextButton(onPressed: () => Navigator.pop(dialogo, true), child: const Text('Enviar')),
        ],
      ),
    );
    if (confirma == true) await estado.enviarInforme(dia);
  }

  /// «6 fotos de este día». Lo que falta de la lista se completa los días que siguen.
  static String _fotosDelDia(DiaServicio dia) {
    final n = dia.informe.expand((c) => c.tomas).where((t) => t.diaId == dia.id).length;
    return '${n == 1 ? '1 foto' : '$n fotos'} de este día. '
        'Lo que falta de la lista se completa los días que siguen.';
  }

  @override
  Widget build(BuildContext context) => FilledButton.icon(
        onPressed: () => _enviar(context),
        icon: const Icon(Icons.send_rounded, size: 20),
        label: Text(dia.envio == null ? 'Enviar informe al analista' : 'Enviar el informe corregido'),
      );
}

/// Quién dio el OK por teléfono: se elige de la lista de la base o se escribe.
class _HojaOk extends StatefulWidget {
  const _HojaOk({required this.analistas});

  final List<String> analistas;

  @override
  State<_HojaOk> createState() => _HojaOkState();
}

class _HojaOkState extends State<_HojaOk> {
  static const _otro = '';

  final _nombre = TextEditingController();
  late String? _elegido = widget.analistas.isEmpty ? _otro : null;
  String? _error;

  @override
  void dispose() {
    _nombre.dispose();
    super.dispose();
  }

  void _registrar() {
    final nombre = _elegido == _otro ? _nombre.text.trim() : _elegido;
    if (nombre == null || nombre.length < 3) {
      setState(() => _error = _elegido == _otro ? 'Escribe su nombre.' : 'Elige quién te dio el OK.');
      return;
    }
    Navigator.of(context).pop(nombre);
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: SafeArea(
          top: false,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Flexible(
                child: ListView(shrinkWrap: true, children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 20, 16, 4),
                    child: Text(
                      '¿Quién te dio el OK?',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                    child: Text(
                      'Quedará registrado que, por falta de señal, te comunicaste con el analista '
                      'y te dio el OK. Lo confirmará cuando le llegue el informe.',
                      style: TextStyle(fontSize: 14.5, height: 1.4, color: Marca.textoSuave),
                    ),
                  ),
                  if (widget.analistas.isNotEmpty)
                    RadioGroup<String>(
                      groupValue: _elegido,
                      onChanged: (valor) => setState(() {
                        _elegido = valor;
                        _error = null;
                      }),
                      child: Column(children: [
                        for (final nombre in widget.analistas)
                          RadioListTile<String>(
                            value: nombre,
                            activeColor: Marca.azul,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                            title: Text(nombre, style: const TextStyle(fontSize: 16)),
                          ),
                        RadioListTile<String>(
                          value: _otro,
                          activeColor: Marca.azul,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                          title: const Text('Otra persona', style: TextStyle(fontSize: 16)),
                        ),
                      ]),
                    ),
                  if (_elegido == _otro)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      child: Campo(
                        etiqueta: 'Nombre del analista',
                        hijo: TextField(
                          controller: _nombre,
                          maxLength: 120,
                          textCapitalization: TextCapitalization.words,
                          decoration: InputDecoration(counterText: '', errorText: _error),
                          onChanged: (_) => _error == null ? null : setState(() => _error = null),
                        ),
                      ),
                    )
                  else if (_error != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                      child: Aviso.error(texto: _error!),
                    ),
                ]),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _registrar,
                    child: const Text('Registrar el OK'),
                  ),
                ),
              ),
            ]),
          ),
        ),
      );
}
