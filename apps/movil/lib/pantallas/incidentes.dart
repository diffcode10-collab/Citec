import 'package:material_ui/material_ui.dart';

import '../modelos.dart';
import '../tema.dart';
import '../ui/comunes.dart';
import 'fotos.dart';

/// Incidentes del servicio: lo reportado y el acceso para reportar otro.
class PantallaIncidentes extends StatelessWidget {
  const PantallaIncidentes({super.key, required this.diaId});

  final int diaId;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final dia = estado.dia(diaId);
    final incidentes = dia?.incidentes ?? const <IncidenteCampo>[];
    return Scaffold(
      body: Column(children: [
        Cabecera(titulo: 'Incidentes', apoyo: dia?.cliente),
        const FranjaSync(),
        Expanded(
          child: ListView(padding: EdgeInsets.zero, children: [
            if (incidentes.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(32, 56, 32, 0),
                child: Text(
                  'Sin incidentes en este servicio.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 15.5, color: Marca.textoSuave),
                ),
              ),
            for (final incidente in incidentes)
              Linea(
                inicio: estado.incidentePorEnviar(incidente)
                    ? const Redondo.aviso(Icons.cloud_upload_outlined)
                    : const Redondo.ok(Icons.check_rounded),
                titulo: incidente.descripcion,
                detalle: [
                  'A las ${horaDe(incidente.ocurridoEn)}',
                  estado.incidentePorEnviar(incidente) ? 'por enviar' : 'enviado a la oficina',
                ].join(' · '),
              ),
          ]),
        ),
        if (dia != null)
          PieFijo(hijos: [
            FilledButton.icon(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => PantallaIncidente(diaId: diaId)),
              ),
              icon: const Icon(Icons.warning_amber_rounded, size: 20),
              label: const Text('Reportar un incidente'),
            ),
          ]),
      ]),
    );
  }
}

/// Reportar un incidente: qué pasó y una foto opcional.
class PantallaIncidente extends StatefulWidget {
  const PantallaIncidente({super.key, required this.diaId});

  final int diaId;

  @override
  State<PantallaIncidente> createState() => _PantallaIncidenteState();
}

class _PantallaIncidenteState extends State<PantallaIncidente> with FotoDeFormulario {
  final _descripcion = TextEditingController();
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _descripcion.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final estado = Alcance.leer(context);
    final dia = estado.dia(widget.diaId);
    final error = dia == null
        ? 'Este servicio ya no está en tu lista.'
        : _descripcion.text.trim().length < 3
            ? 'Describe qué pasó.'
            : null;
    if (error != null) {
      setState(() => _error = error);
      // Con el teclado abierto el aviso del formulario puede quedar tapado.
      avisar(context, error);
      return;
    }
    setState(() => _guardando = fotoUsada = true);
    final navegador = Navigator.of(context);
    final mensajero = ScaffoldMessenger.of(context);
    await estado.reportarIncidente(dia!, descripcion: _descripcion.text, foto: foto);
    navegador.pop();
    mensajero
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Incidente guardado.')));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(children: [
          Cabecera(
            titulo: 'Reportar un incidente',
            apoyo: Alcance.de(context).dia(widget.diaId)?.cliente,
          ),
          Expanded(
            child: ListView(padding: const EdgeInsets.all(16), children: [
              const Padding(
                padding: EdgeInsets.only(bottom: 16),
                child: Aviso(
                  titulo: 'Si hay peligro, primero avisa por teléfono.',
                  texto: 'Sin señal, este reporte llega a la oficina recién cuando se envía.',
                ),
              ),
              Campo(
                etiqueta: '¿Qué pasó?',
                hijo: TextField(
                  controller: _descripcion,
                  minLines: 3,
                  maxLines: 6,
                  maxLength: 1000,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: const InputDecoration(
                    hintText: 'Qué ocurrió, dónde y si hay alguien afectado',
                    counterText: '',
                  ),
                  onChanged: (_) => _error == null ? null : setState(() => _error = null),
                ),
              ),
              CampoFoto(
                etiqueta: 'Foto (opcional)',
                ayuda: 'Solo si es seguro tomarla.',
                boton: 'Tomar foto',
                foto: foto,
                alFotografiar: () => fotografiar(widget.diaId, 'Foto del incidente'),
              ),
              if (_error != null) Aviso.error(texto: _error!),
            ]),
          ),
          PieFijo(hijos: [
            FilledButton(
              onPressed: _guardando ? null : _guardar,
              child: const Text('Guardar incidente'),
            ),
          ]),
        ]),
      );
}
