import 'package:material_ui/material_ui.dart';

/// Una paleta completa de la app. Hay dos: [Paleta.clara] y [Paleta.oscura] (mismos papeles,
/// otros valores; ver `docs/12-paleta-de-colores.md`).
class Paleta {
  const Paleta({
    required this.azul,
    required this.azulOscuro,
    required this.azulNoche,
    required this.azulSuave,
    required this.azulClaro,
    required this.azulMedio,
    required this.azulBorde,
    required this.barra,
    required this.sobre,
    required this.ambarSuave,
    required this.ambarTexto,
    required this.fondo,
    required this.gris,
    required this.bordeCampo,
    required this.textoTenue,
    required this.superficie,
    required this.superficieAlta,
    required this.borde,
    required this.texto,
    required this.textoSuave,
    required this.exito,
    required this.exitoSuave,
    required this.error,
    required this.errorSuave,
  });

  /// Acento: botones principales, enlaces e íconos activos.
  final Color azul;
  final Color azulOscuro;

  /// Franjas oscuras con texto blanco (cronómetro, resumen).
  final Color azulNoche;
  final Color azulSuave;
  final Color azulClaro;
  final Color azulMedio;
  final Color azulBorde;

  /// Fondo de la cabecera. El texto sobre ella es siempre blanco.
  final Color barra;

  /// Texto e íconos sobre un relleno [azul].
  final Color sobre;
  final Color ambarSuave;
  final Color ambarTexto;
  final Color fondo;
  final Color gris;
  final Color bordeCampo;
  final Color textoTenue;
  final Color superficie;

  /// Superficies que flotan sobre la pantalla (avisos breves).
  final Color superficieAlta;
  final Color borde;
  final Color texto;
  final Color textoSuave;
  final Color exito;
  final Color exitoSuave;
  final Color error;
  final Color errorSuave;

  static const clara = Paleta(
    azul: Color(0xFF084D9B),
    azulOscuro: Color(0xFF194277),
    azulNoche: Color(0xFF091F3C),
    azulSuave: Color(0xFFF2F7FE),
    azulClaro: Color(0xFFE2EEFE),
    azulMedio: Color(0xFFA1C3F3),
    azulBorde: Color(0xFFC5DDFE),
    barra: Color(0xFF084D9B),
    sobre: Colors.white,
    ambarSuave: Color(0xFFFAEBD0),
    ambarTexto: Color(0xFF6E5003),
    fondo: Color(0xFFF4F7FB),
    gris: Color(0xFFE8EDF5),
    bordeCampo: Color(0xFFBCC1C9),
    textoTenue: Color(0xFF676C73),
    superficie: Colors.white,
    superficieAlta: Color(0xFF091F3C),
    borde: Color(0xFFD6DBE3),
    texto: Color(0xFF2C3136),
    textoSuave: Color(0xFF51565C),
    exito: Color(0xFF026B40),
    exitoSuave: Color(0xFFE6F4EC),
    error: Color(0xFFBA1200),
    errorSuave: Color(0xFFFDECEA),
  );

  static const oscura = Paleta(
    azul: Color(0xFF8AB8F5),
    azulOscuro: Color(0xFFA9C8F5),
    azulNoche: Color(0xFF10294A),
    azulSuave: Color(0xFF12233A),
    azulClaro: Color(0xFF17304F),
    azulMedio: Color(0xFF3A679F),
    azulBorde: Color(0xFF1F416B),
    barra: Color(0xFF10294A),
    sobre: Color(0xFF07182D),
    ambarSuave: Color(0xFF33290D),
    ambarTexto: Color(0xFFF0C452),
    fondo: Color(0xFF141C27),
    gris: Color(0xFF1B2532),
    bordeCampo: Color(0xFF3F4C5E),
    textoTenue: Color(0xFF9AA5B3),
    superficie: Color(0xFF0E151E),
    superficieAlta: Color(0xFF2F3D50),
    borde: Color(0xFF263242),
    texto: Color(0xFFE8EDF5),
    textoSuave: Color(0xFFB6C0CC),
    exito: Color(0xFF5FD3A0),
    exitoSuave: Color(0xFF0F2E22),
    error: Color(0xFFFF8A7A),
    errorSuave: Color(0xFF3A1612),
  );
}

/// Colores de la marca CITEC según la apariencia en uso. La app cambia de paleta con
/// [Marca.usar]; las pantallas leen siempre de aquí.
abstract final class Marca {
  static Paleta _p = Paleta.clara;

  static bool get oscuro => identical(_p, Paleta.oscura);

  static void usar(Brightness brillo) =>
      _p = brillo == Brightness.dark ? Paleta.oscura : Paleta.clara;

  static const ambar = Color(0xFFFCBB0F);

  /// Texto de apoyo sobre [barra] y [azulNoche], que son oscuras en las dos apariencias.
  static const sobreBarra = Color(0xFFE2EEFE);

  static Color get azul => _p.azul;
  static Color get azulOscuro => _p.azulOscuro;
  static Color get azulNoche => _p.azulNoche;
  static Color get azulSuave => _p.azulSuave;
  static Color get azulClaro => _p.azulClaro;
  static Color get azulMedio => _p.azulMedio;
  static Color get azulBorde => _p.azulBorde;
  static Color get barra => _p.barra;
  static Color get sobre => _p.sobre;
  static Color get ambarSuave => _p.ambarSuave;
  static Color get ambarTexto => _p.ambarTexto;
  static Color get fondo => _p.fondo;
  static Color get gris => _p.gris;
  static Color get bordeCampo => _p.bordeCampo;
  static Color get textoTenue => _p.textoTenue;
  static Color get superficie => _p.superficie;
  static Color get superficieAlta => _p.superficieAlta;
  static Color get borde => _p.borde;
  static Color get texto => _p.texto;
  static Color get textoSuave => _p.textoSuave;
  static Color get exito => _p.exito;
  static Color get exitoSuave => _p.exitoSuave;
  static Color get error => _p.error;
  static Color get errorSuave => _p.errorSuave;
}

const _titulos = 'Poppins';

/// Tema de la app: Material 3 con la marca, pensado para leerse bajo el sol y usarse con guantes
/// o con una mano (texto grande, botones altos, contraste fuerte).
ThemeData temaCitec(Brightness brillo) {
  Marca.usar(brillo);
  final esquema = ColorScheme.fromSeed(
    seedColor: Marca.azul,
    brightness: brillo,
  ).copyWith(
    primary: Marca.azul,
    onPrimary: Marca.sobre,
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
    appBarTheme: AppBarTheme(
      backgroundColor: Marca.barra,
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
        side: BorderSide(color: Marca.azulMedio, width: 1.5),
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
      fillColor: Marca.superficie,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(color: Marca.bordeCampo, width: 1.5),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(color: Marca.bordeCampo, width: 1.5),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(color: Marca.azul, width: 2),
      ),
      hintStyle: TextStyle(color: Marca.textoTenue, fontSize: 16),
      labelStyle: TextStyle(color: Marca.textoSuave, fontSize: 16),
      floatingLabelStyle: TextStyle(color: Marca.azul, fontSize: 16),
    ),
    cardTheme: CardThemeData(
      color: Marca.superficie,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.all(Radius.circular(18)),
        side: BorderSide(color: Marca.borde),
      ),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: Marca.superficie,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Marca.superficieAlta,
      contentTextStyle: TextStyle(color: Colors.white, fontSize: 15),
    ),
    dividerTheme: DividerThemeData(color: Marca.gris, thickness: 1, space: 1),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Marca.superficie,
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
