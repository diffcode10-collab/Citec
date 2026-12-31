import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../servicios/dictado.dart';
import '../tema.dart';
import 'comunes.dart';

/// Cuadro de texto para describir lo que se hizo o lo que pasó: se escribe o se dicta con el
/// micrófono. Lo dictado se transcribe ahí mismo y se puede corregir; el audio no se guarda.
class CampoTexto extends StatefulWidget {
  const CampoTexto({
    super.key,
    required this.controlador,
    required this.pista,
    required this.maximo,
    this.lineas = 2,
    this.lineasMaximas = 5,
    this.error,
    this.alCambiar,
    this.enfocar = false,
  });

  final TextEditingController controlador;
  final String pista;
  final int maximo;
  final int lineas;
  final int lineasMaximas;
  final String? error;
  final ValueChanged<String>? alCambiar;
  final bool enfocar;

  /// Quién transcribe. Las pruebas lo cambian por uno simulado.
  static Oido oido = OidoDelTelefono();

  @override
  State<CampoTexto> createState() => _CampoTextoState();
}

class _CampoTextoState extends State<CampoTexto> {
  bool _dictando = false;

  @override
  void dispose() {
    if (_dictando) {
      _dictando = false;
      unawaited(CampoTexto.oido.callar());
    }
    super.dispose();
  }

  Future<void> _alternar() async {
    if (_dictando) return _parar();
    // Con el teclado abierto se dicta a ciegas: tapa lo que se va transcribiendo.
    FocusManager.instance.primaryFocus?.unfocus();
    unawaited(HapticFeedback.lightImpact());
    setState(() => _dictando = true);
    var fin = FinDictado.conVoz;
    var seOyo = false;
    // El teléfono corta en cada pausa: se sigue escuchando mientras la persona hable.
    while (mounted && _dictando && fin == FinDictado.conVoz && !_lleno) {
      final antes = widget.controlador.text.trimRight();
      fin = await CampoTexto.oido.escuchar((texto) {
        seOyo = true;
        if (mounted && _dictando) _poner(antes, texto);
      });
    }
    if (!mounted || !_dictando) return;
    setState(() => _dictando = false);
    if (fin == FinDictado.sinPermiso) {
      avisar(context, 'Para dictar, permite el micrófono en los ajustes del teléfono.');
    } else if (fin == FinDictado.noDisponible) {
      avisar(context, 'No se pudo dictar. Revisa la señal o escríbelo.');
    } else if (!seOyo) {
      avisar(context, 'No se oyó nada. Toca el micrófono y habla.');
    }
  }

  Future<void> _parar() async {
    setState(() => _dictando = false);
    await CampoTexto.oido.callar();
  }

  bool get _lleno => widget.controlador.text.length >= widget.maximo;

  void _poner(String antes, String dictado) {
    final junto = antes.isEmpty
        ? '${dictado[0].toUpperCase()}${dictado.substring(1)}'
        : '$antes $dictado';
    final texto = junto.length > widget.maximo ? junto.substring(0, widget.maximo) : junto;
    widget.controlador.value = TextEditingValue(
      text: texto,
      selection: TextSelection.collapsed(offset: texto.length),
    );
    widget.alCambiar?.call(texto);
  }

  @override
  Widget build(BuildContext context) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: TextField(
              controller: widget.controlador,
              autofocus: widget.enfocar,
              minLines: widget.lineas,
              maxLines: widget.lineasMaximas,
              maxLength: widget.maximo,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                hintText: _dictando ? 'Habla ahora' : widget.pista,
                counterText: '',
                errorText: widget.error,
                helperText: _dictando ? 'Escuchando… toca el botón para terminar' : null,
                helperStyle: TextStyle(fontSize: 13, color: Marca.azul),
              ),
              onChanged: (texto) {
                // Si se pone a escribir, manda el teclado.
                if (_dictando) unawaited(_parar());
                widget.alCambiar?.call(texto);
              },
            ),
          ),
          const SizedBox(width: 10),
          IconButton.filled(
            tooltip: _dictando ? 'Terminar de dictar' : 'Dictar',
            style: IconButton.styleFrom(
              minimumSize: const Size(54, 54),
              backgroundColor: _dictando ? Marca.error : Marca.azulClaro,
              foregroundColor: _dictando ? Marca.superficie : Marca.azul,
            ),
            onPressed: _alternar,
            icon: Icon(_dictando ? Icons.stop_rounded : Icons.mic_none_rounded, size: 26),
          ),
        ],
      );
}
