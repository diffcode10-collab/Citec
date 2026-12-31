import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../logica/proyeccion.dart';
import '../modelos.dart';
import '../tema.dart';
import '../ui/campo_texto.dart';
import '../ui/comunes.dart';
import 'fotos.dart';

/// Adicionales del servicio: trabajos fuera de lo cotizado que la oficina autoriza o rechaza.
class PantallaAdicionales extends StatelessWidget {
  const PantallaAdicionales({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    final adicionales = dia?.adicionales ?? const <AdicionalCampo>[];
    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Adicionales', apoyo: dia?.cliente),
        const FranjaSync(),
        Expanded(
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            if (adicionales.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(32, 56, 32, 0),
                child: Text(
                  'Si hiciste algo fuera de lo cotizado, infórmalo aquí con su foto.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 15.5, height: 1.4, color: Marca.textoSuave),
                ),
              ),
            for (final adicional in adicionales)
              _FilaAdicional(
                adicional: adicional,
                porEnviar: estado.adicionalPorEnviar(adicional),
              ),
          ]),
        ),
        if (dia != null && sePuedeInformar(dia, estado.hoy))
          PieFijo(hijos: [
            FilledButton.icon(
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
      detalle: ['Cantidad ${adicional.cantidad}', estado, ?adicional.por].join(' · '),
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
                hijo: CampoTexto(
                  controlador: _descripcion,
                  pista: 'Por ejemplo: cambio de una manguera',
                  maximo: 400,
                  alCambiar: _limpiarError,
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
