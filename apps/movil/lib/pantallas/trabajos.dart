import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';
import 'fotos.dart';

/// Trabajos realizados: el líder marca lo cotizado que sí se hizo e informa lo que salió de más.
class PantallaTrabajos extends StatelessWidget {
  const PantallaTrabajos({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    if (dia == null) {
      return const Scaffold(body: Column(children: [Cabecera(titulo: 'Trabajos realizados')]));
    }
    final trabajos = dia.trabajos;
    final adicionales = dia.adicionales;
    return Scaffold(
      body: Column(children: [
        const Cabecera(titulo: 'Trabajos realizados', apoyo: 'Marca lo que sí se hizo'),
        const FranjaSync(),
        Expanded(
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            const Seccion('Cotizado'),
            if (trabajos.isEmpty) const _Vacio('Este servicio no tiene partidas cotizadas.'),
            for (final trabajo in trabajos)
              _FilaTrabajo(
                trabajo: trabajo,
                alCambiar: (hecho) => estado.marcarTrabajo(dia, trabajo, realizado: hecho),
              ),
            const Seccion('Adicionales'),
            if (adicionales.isEmpty) const _Vacio('Si hiciste algo fuera de lo cotizado, infórmalo.'),
            for (final adicional in adicionales)
              _FilaAdicional(
                adicional: adicional,
                porEnviar: estado.adicionalPorEnviar(adicional),
              ),
          ]),
        ),
        PieFijo(hijos: [
          OutlinedButton.icon(
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => PantallaAdicional(diaId: diaId)),
            ),
            icon: const Icon(Icons.add_rounded),
            label: const Text('Informar un adicional'),
          ),
        ]),
      ]),
    );
  }
}

class _Vacio extends StatelessWidget {
  const _Vacio(this.texto);

  final String texto;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
        child: Text(texto, style: TextStyle(fontSize: 14.5, color: Marca.textoSuave)),
      );
}

/// Toda la fila marca y desmarca: con guantes es más fácil que acertar a la casilla.
class _FilaTrabajo extends StatelessWidget {
  const _FilaTrabajo({required this.trabajo, required this.alCambiar});

  final TrabajoCotizado trabajo;
  final ValueChanged<bool> alCambiar;

  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: Linea(
          titulo: trabajo.descripcion,
          detalle: [trabajo.cantidad, ?trabajo.unidad].join(' '),
          inicio: Checkbox(
            value: trabajo.realizado,
            activeColor: Marca.exito,
            onChanged: (valor) => alCambiar(valor ?? false),
          ),
          fin: const SizedBox.shrink(),
          alTocar: () => alCambiar(!trabajo.realizado),
        ),
      );
}

class _FilaAdicional extends StatelessWidget {
  const _FilaAdicional({required this.adicional, required this.porEnviar});

  final AdicionalCampo adicional;
  final bool porEnviar;

  @override
  Widget build(BuildContext context) {
    final (inicio, estado) = porEnviar
        ? (const Redondo.aviso(Icons.cloud_upload_outlined), 'por enviar')
        : switch (adicional.estado) {
            EstadoAdicional.autorizado => (const Redondo.ok(Icons.check_rounded), 'autorizado'),
            EstadoAdicional.rechazado => (
                const Redondo.error(Icons.close_rounded),
                [
                  'no autorizado',
                  if (adicional.respuesta != null) adicional.respuesta!,
                ].join(': ')
              ),
            _ => (
                const Redondo.aviso(Icons.hourglass_empty_rounded),
                'pendiente de autorizar',
              ),
          };
    return Linea(
      inicio: inicio,
      titulo: adicional.descripcion,
      detalle: 'Cantidad ${adicional.cantidad} · $estado',
    );
  }
}

/// Informar un adicional: qué se hizo, cuánto y la foto que lo sustenta.
class PantallaAdicional extends StatefulWidget {
  const PantallaAdicional({super.key, required this.diaId});

  final int diaId;

  @override
  State<PantallaAdicional> createState() => _PantallaAdicionalState();
}

class _PantallaAdicionalState extends State<PantallaAdicional> with FotoDeFormulario {
  final _descripcion = TextEditingController();
  final _cantidad = TextEditingController(text: '1');
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _descripcion.dispose();
    _cantidad.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final estado = Alcance.leer(context);
    final dia = estado.dia(widget.diaId);
    final cantidad = normalizarCantidad(_cantidad.text);
    final sustento = foto;
    final String? error;
    if (dia == null) {
      error = 'Este servicio ya no está en tu lista.';
    } else if (_descripcion.text.trim().length < 3) {
      error = 'Describe el trabajo adicional.';
    } else if (cantidad == null) {
      error = 'Escribe una cantidad mayor que cero.';
    } else if (sustento == null) {
      error = 'Toma la foto que sustenta el adicional.';
    } else {
      error = null;
    }
    if (error != null) {
      setState(() => _error = error);
      // Con el teclado abierto el aviso del formulario puede quedar tapado.
      avisar(context, error);
      return;
    }
    setState(() => _guardando = fotoUsada = true);
    final navegador = Navigator.of(context);
    final mensajero = ScaffoldMessenger.of(context);
    await estado.registrarAdicional(
      dia!,
      descripcion: _descripcion.text,
      cantidad: cantidad!,
      foto: sustento!,
    );
    navegador.pop();
    mensajero
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Adicional guardado.')));
  }

  void _limpiarError(String _) {
    if (_error != null) setState(() => _error = null);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(children: [
          Cabecera(
            titulo: 'Informar un adicional',
            apoyo: Alcance.de(context).dia(widget.diaId)?.cliente,
          ),
          Expanded(
            child: ListView(padding: const EdgeInsets.all(16), children: [
              Campo(
                etiqueta: '¿Qué se hizo?',
                hijo: TextField(
                  controller: _descripcion,
                  minLines: 2,
                  maxLines: 4,
                  maxLength: 400,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: const InputDecoration(
                    hintText: 'Por ejemplo: cambio de una manguera',
                    counterText: '',
                  ),
                  onChanged: _limpiarError,
                ),
              ),
              Campo(
                etiqueta: 'Cantidad',
                hijo: TextField(
                  controller: _cantidad,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
                  style: const TextStyle(fontSize: 17, fontFeatures: cifras),
                  onChanged: _limpiarError,
                ),
              ),
              CampoFoto(
                etiqueta: 'Foto de sustento',
                ayuda: 'Sin foto, la oficina no puede cobrar el adicional.',
                boton: 'Tomar foto',
                foto: foto,
                alFotografiar: () => fotografiar(widget.diaId, 'Sustento del adicional'),
              ),
              const Aviso.info(
                texto: 'Queda pendiente hasta que la oficina lo autorice. Te avisamos aquí mismo.',
              ),
              if (_error != null) ...[const SizedBox(height: 12), Aviso.error(texto: _error!)],
            ]),
          ),
          PieFijo(hijos: [
            FilledButton(
              onPressed: _guardando ? null : _guardar,
              child: const Text('Guardar adicional'),
            ),
          ]),
        ]),
      );
}
