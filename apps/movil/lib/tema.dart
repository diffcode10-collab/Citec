import 'package:material_ui/material_ui.dart';

/// Colores de la marca CITEC y sus escalas (ver `docs/12-paleta-de-colores.md`).
abstract final class Marca {
  static const azul = Color(0xFF084D9B);
  static const azulOscuro = Color(0xFF194277);
  static const azulNoche = Color(0xFF091F3C);
  static const azulSuave = Color(0xFFF2F7FE);
  static const azulClaro = Color(0xFFE2EEFE);
  static const azulMedio = Color(0xFFA1C3F3);
  static const azulBorde = Color(0xFFC5DDFE);
  static const ambar = Color(0xFFFCBB0F);
  static const ambarSuave = Color(0xFFFAEBD0);
  static const ambarTexto = Color(0xFF6E5003);

  static const fondo = Color(0xFFF4F7FB);
  static const gris = Color(0xFFE8EDF5);
  static const bordeCampo = Color(0xFFBCC1C9);
  static const textoTenue = Color(0xFF676C73);
  static const superficie = Colors.white;
  static const borde = Color(0xFFD6DBE3);
  static const texto = Color(0xFF2C3136);
  static const textoSuave = Color(0xFF51565C);

  static const exito = Color(0xFF026B40);
  static const exitoSuave = Color(0xFFE6F4EC);
  static const error = Color(0xFFBA1200);
  static const errorSuave = Color(0xFFFDECEA);
}

const _titulos = 'Poppins';

/// Tema de la app: Material 3 con la marca, pensado para leerse bajo el sol y usarse con guantes
/// o con una mano (texto grande, botones altos, contraste fuerte).
ThemeData temaCitec() {
  final esquema = ColorScheme.fromSeed(
    seedColor: Marca.azul,
    brightness: Brightness.light,
  ).copyWith(
    primary: Marca.azul,
    onPrimary: Colors.white,
    secondary: Marca.azulOscuro,
    surface: Marca.superficie,
    onSurface: Marca.texto,
    onSurfaceVariant: Marca.textoSuave,
    outline: Marca.borde,
    outlineVariant: Marca.borde,
    error: Marca.error,
  );

  const forma = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(12)));
  final base = ThemeData(colorScheme: esquema, useMaterial3: true);
  final texto = base.textTheme.apply(bodyColor: Marca.texto, displayColor: Marca.texto);

  TextStyle? titulo(TextStyle? estilo, double tamano) => estilo?.copyWith(
        fontFamily: _titulos,
        fontWeight: FontWeight.w600,
        fontSize: tamano,
        height: 1.2,
        letterSpacing: -0.2,
        color: Marca.texto,
      );

  return base.copyWith(
    scaffoldBackgroundColor: Marca.superficie,
    textTheme: texto.copyWith(
      headlineMedium: titulo(texto.headlineMedium, 26),
      headlineSmall: titulo(texto.headlineSmall, 22),
      titleLarge: titulo(texto.titleLarge, 19),
      titleMedium: titulo(texto.titleMedium, 16.5),
      titleSmall: texto.titleSmall?.copyWith(
        fontFamily: _titulos,
        fontWeight: FontWeight.w500,
        fontSize: 13,
        letterSpacing: 0.4,
        color: Marca.textoSuave,
      ),
      bodyLarge: texto.bodyLarge?.copyWith(fontSize: 16.5, height: 1.4),
      bodyMedium: texto.bodyMedium?.copyWith(fontSize: 15, height: 1.4),
      bodySmall: texto.bodySmall?.copyWith(fontSize: 13.5, height: 1.35, color: Marca.textoSuave),
      labelLarge: texto.labelLarge?.copyWith(
        fontFamily: _titulos,
        fontWeight: FontWeight.w600,
        fontSize: 16,
      ),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: Marca.azul,
      foregroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontFamily: _titulos,
        fontWeight: FontWeight.w600,
        fontSize: 19,
        color: Colors.white,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: forma,
        textStyle: const TextStyle(fontFamily: _titulos, fontWeight: FontWeight.w600, fontSize: 16),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(48),
        shape: forma,
        foregroundColor: Marca.azul,
        side: const BorderSide(color: Marca.azulMedio, width: 1.5),
        textStyle: const TextStyle(fontFamily: _titulos, fontWeight: FontWeight.w600, fontSize: 15),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        minimumSize: const Size(48, 48),
        foregroundColor: Marca.azul,
        textStyle: const TextStyle(fontFamily: _titulos, fontWeight: FontWeight.w600, fontSize: 15),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Marca.bordeCampo, width: 1.5),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Marca.bordeCampo, width: 1.5),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Marca.azul, width: 2),
      ),
      hintStyle: const TextStyle(color: Marca.textoTenue, fontSize: 16),
      labelStyle: const TextStyle(color: Marca.textoSuave, fontSize: 16),
      floatingLabelStyle: const TextStyle(color: Marca.azul, fontSize: 16),
    ),
    cardTheme: const CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.all(Radius.circular(18)),
        side: BorderSide(color: Marca.borde),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
    ),
    snackBarTheme: const SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Marca.azulNoche,
      contentTextStyle: TextStyle(color: Colors.white, fontSize: 15),
    ),
    dividerTheme: const DividerThemeData(color: Marca.gris, thickness: 1, space: 1),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      indicatorColor: Marca.azulClaro,
      height: 68,
      iconTheme: WidgetStateProperty.resolveWith(
        (e) => IconThemeData(
          color: e.contains(WidgetState.selected) ? Marca.azul : Marca.textoTenue,
        ),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (e) => TextStyle(
          fontSize: 12,
          fontWeight: e.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w500,
          color: e.contains(WidgetState.selected) ? Marca.azul : Marca.textoTenue,
        ),
      ),
    ),
  );
}
