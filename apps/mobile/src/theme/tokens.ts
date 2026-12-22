/**
 * Sistema de diseño oficial de DevPulse extraído fielmente de docs/DESIGN.md.
 * Lenguaje visual: Crisp & Technical, modo claro por defecto, optimizado para 390px.
 */

export const colors = {
  // Estados semánticos
  success: '#15803D',
  onSuccess: '#FFFFFF',
  successContainer: '#DCFCE7',
  onSuccessContainer: '#14532D',

  warning: '#B45309',
  onWarning: '#FFFFFF',
  warningContainer: '#FEF3C7',
  onWarningContainer: '#78350F',

  // Diff móvil
  diffAddBg: '#ECFDF5',
  diffAddText: '#065F46',
  diffDelBg: '#FEF2F2',
  diffDelText: '#991B1B',

  // Paleta principal (light mode por defecto)
  primary: '#95002A',
  onPrimary: '#FFFFFF',
  primaryContainer: '#BE123C',
  onPrimaryContainer: '#FFFFFF',
  primaryTint: '#FFEDEC',
  onPrimaryTint: '#67001B',

  secondary: '#006398',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#E7F2FF',
  onSecondaryContainer: '#003351',

  tertiary: '#00524B',
  onTertiary: '#FFFFFF',

  error: '#BA1A1A',
  onError: '#FFFFFF',
  errorContainer: '#FFDAD6',
  onErrorContainer: '#93000A',

  // Superficies neutras y bordes
  surface: '#F9F9F9',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#F3F3F3',
  surfaceContainer: '#EEEEEE',
  surfaceContainerHigh: '#E8E8E8',
  surfaceContainerHighest: '#E2E2E2',

  onSurface: '#1A1C1C',
  onSurfaceMuted: '#5D5F5F',
  outline: '#767777',
  outlineVariant: '#E2E2E2',

  inverseSurface: '#1A1C1C',
  inverseOnSurface: '#F3F3F3',
} as const;

export const fontFamilies = {
  display: 'Plus Jakarta Sans',
  body: 'Inter',
  mono: 'JetBrains Mono',
} as const;

export const loadedFontFaces = {
  displaySemiBold: 'PlusJakartaSans_600SemiBold',
  displayBold: 'PlusJakartaSans_700Bold',
  bodyRegular: 'Inter_400Regular',
  bodySemiBold: 'Inter_600SemiBold',
  monoMedium: 'JetBrainsMono_500Medium',
} as const;

export const typography = {
  headlineLg: {
    fontFamily: loadedFontFaces.displayBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  headlineLgMobile: {
    fontFamily: loadedFontFaces.displayBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  headlineMd: {
    fontFamily: loadedFontFaces.displayBold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
  },
  titleMd: {
    fontFamily: loadedFontFaces.displaySemiBold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  bodyMd: {
    fontFamily: loadedFontFaces.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  bodySm: {
    fontFamily: loadedFontFaces.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  labelLg: {
    fontFamily: loadedFontFaces.bodySemiBold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 0,
  },
  labelMd: {
    fontFamily: loadedFontFaces.bodySemiBold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
  },
  labelSm: {
    fontFamily: loadedFontFaces.bodySemiBold,
    fontSize: 12,
    lineHeight: 14,
    letterSpacing: 0.2,
  },
  monoMd: {
    fontFamily: loadedFontFaces.monoMedium,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  monoSm: {
    fontFamily: loadedFontFaces.monoMedium,
    fontSize: 12,
    lineHeight: 17,
    letterSpacing: 0,
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
  pageX: 16,
} as const;

export const radii = {
  xs: 4,
  sm: 8,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
} as const;

export const motion = {
  stateChange: {
    durationMs: 100,
    delayMs: 0,
    timingFunction: 'ease-out',
  },
  surfaceEnter: {
    durationMs: 200,
    delayMs: 0,
    timingFunction: 'cubic-bezier(0.2, 0, 0, 1)',
  },
} as const;

export const theme = {
  colors,
  fontFamilies,
  loadedFontFaces,
  typography,
  spacing,
  radii,
  motion,
} as const;

export type DevPulseTheme = typeof theme;
