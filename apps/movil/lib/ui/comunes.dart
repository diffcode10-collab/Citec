import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../estado.dart';
import '../modelos.dart';
import '../tema.dart';

/// Da acceso al [EstadoApp] desde cualquier pantalla y la redibuja cuando cambia.
class Alcance extends InheritedNotifier<EstadoApp> {
  const Alcance({super.key, required EstadoApp estado, required super.child})
      : super(notifier: estado);

  static EstadoApp de(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<Alcance>()!.notifier!;

  /// Para llamar acciones sin suscribirse a los cambios.
  static EstadoApp leer(BuildContext context) =>
      context.getInheritedWidgetOfExactType<Alcance>()!.notifier!;
}

String _mayuscula(String texto) =>
    texto.isEmpty ? texto : texto[0].toUpperCase() + texto.substring(1);

/// «Miércoles 23 de diciembre» a partir de `AAAA-MM-DD`.
String fechaLarga(String fecha) =>
    _mayuscula(DateFormat("EEEE d 'de' MMMM", 'es').format(DateTime.parse(fecha)));

/// «jueves 24».
String diaYNumero(String fecha) => DateFormat('EEEE d', 'es').format(DateTime.parse(fecha));

/// «08:12».
String horaDe(DateTime momento) => DateFormat('HH:mm').format(momento.toLocal());

/// «1 h 14 min».
String duracion(Duration lapso) {
  final minutos = lapso.inMinutes < 0 ? 0 : lapso.inMinutes;
  if (minutos < 60) return '$minutos min';
  return '${minutos ~/ 60} h ${minutos % 60} min';
}

/// «1,000» a partir de `1000.00`.
String galones(String capacidad) {
  final partes = capacidad.split('.');
  final decimal = partes.length > 1 ? partes[1].replaceFirst(RegExp(r'0+$'), '') : '';
  final conComas = partes[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+$)'), (_) => ',');
  return decimal.isEmpty ? conComas : '$conComas.$decimal';
}

/// Números alineados en columnas (horas, montos, conteos).
const cifras = [FontFeature.tabularFigures()];

/// «Culminar servicio» o «Culminar el día 1», según el servicio dure uno o varios días.
String accionDia(String verbo, DiaServicio dia) =>
    dia.total > 1 ? '$verbo el día ${dia.numero}' : '$verbo servicio';

/// Barra azul superior: título, una línea de apoyo y acciones.
class Cabecera extends StatelessWidget {
  const Cabecera({
    super.key,
    required this.titulo,
    this.apoyo,
    this.conLogo = false,
    this.acciones = const [],
  });

  final String titulo;
  final String? apoyo;

  /// En las pantallas raíz va el isotipo; en las demás, el botón de volver.
  final bool conLogo;
  final List<Widget> acciones;

  @override
  Widget build(BuildContext context) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.light,
        child: Material(
          color: Marca.barra,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: EdgeInsets.fromLTRB(conLogo ? 16 : 4, 6, 4, 14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  if (conLogo)
                    Container(
                      width: 36,
                      height: 32,
                      padding: const EdgeInsets.all(3),
                      margin: const EdgeInsets.only(right: 10),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(7),
                      ),
                      child: Image.asset(
                        'assets/marca/isotipo-citec.png',
                        excludeFromSemantics: true,
                      ),
                    )
                  else
                    IconButton(
                      tooltip: 'Volver',
                      color: Colors.white,
                      icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
                      onPressed: () => Navigator.of(context).maybePop(),
                    ),
                  Expanded(
                    child: Semantics(
                      header: true,
                      child: Text(
                        titulo,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontFamily: 'Poppins',
                          fontWeight: FontWeight.w600,
                          fontSize: 19,
                          height: 1.2,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                  ...acciones,
                  if (acciones.isEmpty) const SizedBox(width: 12, height: 48),
                ]),
                if (apoyo != null)
                  Padding(
                    padding: EdgeInsets.only(left: conLogo ? 0 : 48, right: 12, top: 2),
                    child: Text(
                      apoyo!,
                      style: TextStyle(fontSize: 13.5, color: Marca.sobreBarra, height: 1.3),
                    ),
                  ),
              ]),
            ),
          ),
        ),
      );
}

/// Franja de envío a todo el ancho: se sabe siempre si el trabajo ya llegó.
class FranjaSync extends StatelessWidget {
  const FranjaSync({super.key, this.alTocar});

  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final estado = Alcance.de(context);
    final porEnviar = estado.porEnviar;
    final rechazadas = estado.sinAceptar;
    final registros = porEnviar == 1 ? '1 registro guardado' : '$porEnviar registros guardados';

    final (String fuerte, String resto, IconData icono, Color fondo, Color color) = () {
      if (rechazadas > 0) {
        return (
          rechazadas == 1 ? '1 registro no se aceptó.' : '$rechazadas registros no se aceptaron.',
          'Revísalo en Envíos',
          Icons.error_outline_rounded,
          Marca.errorSuave,
          Marca.error,
        );
      }
      if (estado.sincronizando) {
        return (
          porEnviar > 0 ? 'Enviando…' : 'Actualizando…',
          porEnviar > 0 ? '$porEnviar por enviar' : '',
          Icons.cloud_upload_outlined,
          Marca.ambarSuave,
          Marca.ambarTexto,
        );
      }
      if (porEnviar > 0) {
        return (
          estado.sinConexion ? 'Sin señal.' : 'Por enviar.',
          '$registros en el teléfono',
          Icons.cloud_upload_outlined,
          Marca.ambarSuave,
          Marca.ambarTexto,
        );
      }
      if (estado.sinConexion) {
        return (
          'Sin señal.',
          'Lo que registres se guarda en el teléfono',
          Icons.cloud_off_outlined,
          Marca.ambarSuave,
          Marca.ambarTexto,
        );
      }
      final ultima = estado.sincronizadoEn;
      return (
        '',
        ultima == null ? 'Aún sin actualizar' : 'Todo enviado · actualizado ${horaDe(ultima)}',
        Icons.check_rounded,
        Marca.exitoSuave,
        Marca.exito,
      );
    }();

    return Semantics(
      button: alTocar != null,
      label: 'Envíos: $fuerte $resto',
      excludeSemantics: true,
      child: Material(
        color: fondo,
        child: InkWell(
          onTap: alTocar,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(children: [
              Icon(icono, size: 18, color: color),
              const SizedBox(width: 8),
              Expanded(
                child: Text.rich(
                  TextSpan(children: [
                    if (fuerte.isNotEmpty)
                      TextSpan(
                        text: '$fuerte ',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    TextSpan(text: resto),
                  ]),
                  maxLines: 2,
                  style: TextStyle(
                    color: color,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                    fontFeatures: cifras,
                  ),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Etiqueta redondeada con texto (y un ícono opcional): el estado nunca va solo en color.
class Etiqueta extends StatelessWidget {
  const Etiqueta({
    super.key,
    required this.texto,
    required Color this._fondo,
    required Color this._color,
    this.icono,
  })  : _tono = 0;

  const Etiqueta.aviso(this.texto, {super.key, this.icono})
      : _fondo = null,
        _color = null,
        _tono = 0;

  const Etiqueta.error(this.texto, {super.key, this.icono})
      : _fondo = null,
        _color = null,
        _tono = 1;

  const Etiqueta.gris(this.texto, {super.key, this.icono})
      : _fondo = null,
        _color = null,
        _tono = 2;

  final String texto;
  final IconData? icono;
  final Color? _fondo;
  final Color? _color;
  final int _tono;

  Color get fondo => _fondo ?? [Marca.ambarSuave, Marca.errorSuave, Marca.gris][_tono];
  Color get color => _color ?? [Marca.ambarTexto, Marca.error, Marca.textoSuave][_tono];

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
        decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(99)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icono != null) ...[Icon(icono, size: 14, color: color), const SizedBox(width: 4)],
          Text(
            texto,
            style: TextStyle(
              color: color,
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              height: 1.5,
              fontFeatures: cifras,
            ),
          ),
        ]),
      );
}

/// Estado del día de servicio.
class ChipEstado extends StatelessWidget {
  const ChipEstado(this.estado, {super.key});

  final String estado;

  @override
  Widget build(BuildContext context) => switch (estado) {
        EstadoDia.enCurso =>
          Etiqueta(texto: 'En curso', fondo: Marca.azul, color: Marca.sobre),
        EstadoDia.ejecutado => Etiqueta(
            texto: 'Culminado',
            icono: Icons.check_rounded,
            fondo: Marca.exitoSuave,
            color: Marca.exito,
          ),
        _ => Etiqueta(texto: 'Programado', fondo: Marca.azulSuave, color: Marca.azul),
      };
}

/// Aviso dentro de la pantalla (bloqueos, rechazos, indicaciones).
class Aviso extends StatelessWidget {
  const Aviso({
    super.key,
    required this.texto,
    this.titulo,
    this.icono = Icons.warning_amber_rounded,
    this.accion,
  }) : _tono = 0;

  const Aviso.error({super.key, required this.texto, this.titulo, this.accion})
      : icono = Icons.error_outline_rounded,
        _tono = 1;

  const Aviso.info({super.key, required this.texto, this.titulo, this.accion})
      : icono = Icons.info_outline_rounded,
        _tono = 2;

  final String texto;
  final String? titulo;
  final IconData icono;
  final int _tono;

  Color get fondo => [Marca.ambarSuave, Marca.errorSuave, Marca.azulSuave][_tono];
  Color get color => [Marca.ambarTexto, Marca.error, Marca.azulOscuro][_tono];
  final Widget? accion;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(10)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icono, color: color, size: 19),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text.rich(
                TextSpan(children: [
                  if (titulo != null)
                    TextSpan(
                      text: '$titulo ',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  TextSpan(text: texto),
                ]),
                style: TextStyle(color: color, fontSize: 14, height: 1.45),
              ),
              ?accion,
            ]),
          ),
        ]),
      );
}

/// Título de sección dentro de una lista.
class Seccion extends StatelessWidget {
  const Seccion(this.titulo, {super.key});

  final String titulo;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 22, 16, 8),
        child: Semantics(
          header: true,
          child: Text(
            titulo,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              letterSpacing: 0.2,
              color: Marca.textoTenue,
            ),
          ),
        ),
      );
}

/// Círculo con ícono que encabeza una [Linea].
class Redondo extends StatelessWidget {
  const Redondo(this.icono, {super.key, this._fondo, this._color})
      : _tono = 0;

  const Redondo.ok(this.icono, {super.key})
      : _fondo = null,
        _color = null,
        _tono = 1;

  const Redondo.aviso(this.icono, {super.key})
      : _fondo = null,
        _color = null,
        _tono = 2;

  const Redondo.error(this.icono, {super.key})
      : _fondo = null,
        _color = null,
        _tono = 3;

  const Redondo.gris(this.icono, {super.key})
      : _fondo = null,
        _color = null,
        _tono = 4;

  final IconData icono;
  final Color? _fondo;
  final Color? _color;
  final int _tono;

  Color get fondo =>
      _fondo ??
      [Marca.azulSuave, Marca.exitoSuave, Marca.ambarSuave, Marca.errorSuave, Marca.gris][_tono];

  Color get color =>
      _color ?? [Marca.azul, Marca.exito, Marca.ambarTexto, Marca.error, Marca.textoTenue][_tono];

  @override
  Widget build(BuildContext context) => Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(color: fondo, shape: BoxShape.circle),
        child: Icon(icono, size: 20, color: color),
      );
}

/// Renglón de lista: ícono, título, detalle y algo al final.
class Linea extends StatelessWidget {
  const Linea({
    super.key,
    required this.titulo,
    this.detalle,
    this.inicio,
    this.fin,
    this.alTocar,
    this.conBorde = true,
  });

  final String titulo;
  final String? detalle;
  final Widget? inicio;
  final Widget? fin;
  final VoidCallback? alTocar;
  final bool conBorde;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: alTocar,
        child: Container(
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            border: conBorde ? Border(bottom: BorderSide(color: Marca.gris)) : null,
          ),
          child: Row(children: [
            if (inicio != null) ...[inicio!, const SizedBox(width: 12)],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(
                  titulo,
                  style: TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w600,
                    height: 1.3,
                    color: Marca.texto,
                    fontFeatures: cifras,
                  ),
                ),
                if (detalle != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      detalle!,
                      style: TextStyle(
                        fontSize: 13.5,
                        height: 1.35,
                        color: Marca.textoSuave,
                        fontFeatures: cifras,
                      ),
                    ),
                  ),
              ]),
            ),
            if (fin != null) ...[const SizedBox(width: 12), fin!],
            if (fin == null && alTocar != null)
              Icon(Icons.chevron_right_rounded, color: Marca.bordeCampo),
          ]),
        ),
      );
}

/// Dato con etiqueta encima, para las rejillas de dos columnas.
class Dato extends StatelessWidget {
  const Dato(this.etiqueta, this.valor, {super.key});

  final String etiqueta;
  final String valor;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(etiqueta, style: TextStyle(fontSize: 13, color: Marca.textoTenue)),
          const SizedBox(height: 2),
          Text(
            valor,
            style: TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w500,
              height: 1.3,
              color: Marca.texto,
              fontFeatures: cifras,
            ),
          ),
        ],
      );
}

/// Dos datos en una fila, a mitades.
class DosDatos extends StatelessWidget {
  const DosDatos(this.izquierda, this.derecha, {super.key});

  final Widget izquierda;
  final Widget derecha;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: izquierda),
          const SizedBox(width: 16),
          Expanded(child: derecha),
        ]),
      );
}

/// Campo de formulario con la etiqueta encima.
class Campo extends StatelessWidget {
  const Campo({super.key, required this.etiqueta, required this.hijo, this.ayuda});

  final String etiqueta;
  final Widget hijo;
  final String? ayuda;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(
            etiqueta,
            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Marca.texto),
          ),
          const SizedBox(height: 6),
          hijo,
          if (ayuda != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(ayuda!, style: TextStyle(fontSize: 13, color: Marca.textoTenue)),
            ),
        ]),
      );
}

/// Cuadro de texto para describir lo que se hizo o lo que pasó.
class CampoTexto extends StatelessWidget {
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

  @override
  Widget build(BuildContext context) => TextField(
        controller: controlador,
        autofocus: enfocar,
        minLines: lineas,
        maxLines: lineasMaximas,
        maxLength: maximo,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(hintText: pista, counterText: '', errorText: error),
        onChanged: alCambiar,
      );
}

/// Zona fija inferior con las acciones principales de la pantalla.
class PieFijo extends StatelessWidget {
  const PieFijo({super.key, required this.hijos});

  final List<Widget> hijos;

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(
          color: Marca.superficie,
          border: Border(top: BorderSide(color: Marca.gris)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              for (final (i, hijo) in hijos.indexed) ...[
                if (i > 0) const SizedBox(height: 10),
                hijo,
              ],
            ]),
          ),
        ),
      );
}

/// Mensaje flotante breve.
void avisar(BuildContext context, String mensaje) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(mensaje)));
}
