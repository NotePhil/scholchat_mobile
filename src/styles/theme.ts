import { useThemeStore } from '../store/useThemeStore';

/**
 * Central design tokens for the mobile app. Colors are managed the same way
 * web does it (scholchat_front/src/CSS/themes.css): a light and a dark
 * palette, where only backgrounds/text/borders flip between modes — brand
 * and status accent colors (primary blue, success/danger/warning) stay the
 * same in both. `primary` matches web's actual --primary-color (#3b82f6),
 * not the indigo that had crept in here.
 */

// ── Tokens that never change between light and dark ─────────────────────────
const staticColors = {
  primary: '#3B82F6', // web --primary-color
  primaryDark: '#1D4ED8', // web --secondary-color
  primaryMid: '#60A5FA', // web --accent-color

  success: '#10B981',
  successDark: '#059669',
  danger: '#EF4444',
  dangerDark: '#DC2626',
  warning: '#F59E0B',
  warningDark: '#D97706',
  info: '#3B82F6',
  infoDark: '#2563EB', // web --hover-color

  // Role accent colours
  teal: '#0D9488',
  purple: '#8B5CF6',
  rose: '#F43F5E',
  amber: '#F59E0B',

  white: '#FFFFFF',
  black: '#000000',

  // Decorative hero gradient (used by gradient headers) — a fixed accent,
  // not a surface, so it doesn't flip with light/dark either (matches web's
  // own .header-primary gradient, which also doesn't change with dark mode).
  heroStart: '#0F172A',
  heroMid: '#1E293B',
  heroEnd: '#334155',
} as const;

// ── Tokens that flip between light and dark — matched to web's themes.css ──
const lightSurfaces = {
  gray: '#64748B', // web --text-secondary
  grayLight: '#E2E8F0', // web --border-color
  grayMid: '#94A3B8', // web --text-tertiary
  background: '#F8FAFC', // web --bg-secondary
  surface: '#FFFFFF', // web --bg-primary
  surfaceElevated: '#F1F5F9', // web --bg-tertiary
  surfaceDim: '#F1F5F9',
  text: '#1E293B', // web --text-primary
  textMuted: '#64748B', // web --text-secondary
  textLight: '#94A3B8', // web --text-tertiary
  border: '#E2E8F0', // web --border-color
  borderLight: '#E2E8F0',

  // Soft tints (chip / badge / notice backgrounds). Pastel on light surfaces.
  primaryLight: '#DBEAFE', // web --light-color
  successLight: '#D1FAE5',
  dangerLight: '#FEF2F2',
  warningLight: '#FFFBEB',
  infoLight: '#EFF6FF',
  tealLight: '#CCFBF1',
  purpleLight: '#EDE9FE',
  roseLight: '#FFF1F2',
  amberLight: '#FFFBEB',

  // Text / icon colours meant to sit ON the soft tints above (or on a surface) at >= 4.5:1.
  primaryText: '#1D4ED8',
  successText: '#047857',
  dangerText: '#B91C1C',
  warningText: '#B45309',
  infoText: '#1D4ED8',

  /** Scrim behind sheets and dialogs. */
  overlay: 'rgba(15, 23, 42, 0.5)',
} as const;

const darkSurfaces = {
  gray: '#CBD5E1',
  grayLight: '#475569',
  grayMid: '#94A3B8',
  background: '#0F172A',
  surface: '#1E293B',
  surfaceElevated: '#334155',
  surfaceDim: '#334155',
  text: '#F8FAFC',
  textMuted: '#CBD5E1',
  textLight: '#94A3B8',
  border: '#475569',
  borderLight: '#475569',

  // Soft tints: translucent accent washes, so a chip never glares as a pastel block on a dark surface.
  primaryLight: 'rgba(59, 130, 246, 0.20)',
  successLight: 'rgba(16, 185, 129, 0.18)',
  dangerLight: 'rgba(239, 68, 68, 0.18)',
  warningLight: 'rgba(245, 158, 11, 0.18)',
  infoLight: 'rgba(59, 130, 246, 0.16)',
  tealLight: 'rgba(13, 148, 136, 0.22)',
  purpleLight: 'rgba(139, 92, 246, 0.20)',
  roseLight: 'rgba(244, 63, 94, 0.18)',
  amberLight: 'rgba(245, 158, 11, 0.18)',

  primaryText: '#93C5FD',
  successText: '#6EE7B7',
  dangerText: '#FCA5A5',
  warningText: '#FCD34D',
  infoText: '#93C5FD',

  overlay: 'rgba(2, 6, 23, 0.66)',
} as const;

/** Every mode-dependent token, widened to `string` so both palettes share one type. */
type SurfaceTokens = { [K in keyof typeof lightSurfaces]: string };

export const lightColors: typeof staticColors & SurfaceTokens = { ...staticColors, ...lightSurfaces };
export const darkColors: typeof staticColors & SurfaceTokens = { ...staticColors, ...darkSurfaces };

/** Default export for any screen not yet converted to `useThemeColors()` — always light, doesn't react to the toggle. */
export const colors = lightColors;

/** Reactive palette — reads the current light/dark mode from `useThemeStore`. Call inside a component body. */
export const useThemeColors = () => useThemeStore((s) => (s.mode === 'dark' ? darkColors : lightColors));

export type ThemeColors = typeof lightColors;

/** Status-bar glyph style for the current mode (dark glyphs on light surfaces and vice versa). */
export const useStatusBarStyle = (): 'light-content' | 'dark-content' =>
  useThemeStore((s) => (s.mode === 'dark' ? 'light-content' : 'dark-content'));

/**
 * Gradient pairs, one per role. Screens used to spell these out as hex literals, which let the same
 * role drift between screens (five slightly different indigo→purple pairs, three navy heroes).
 * All of them carry white text; they are saturated accents, not surfaces, so most stay identical in
 * dark mode. Only `hero` flips (see `useThemeGradients`).
 */
type GradientPair = readonly [string, string];

const lightGradients = {
  /** Brand indigo → purple: primary call-to-action, avatars, step dots. Same pair as the pre-login brand gradient. */
  brand: ['#4F46E5', '#9333EA'] as GradientPair,
  /** Blue → indigo: class / activity actions and heroes. */
  primary: ['#2563EB', '#4F46E5'] as GradientPair,
  /** Violet → pink: scheduling flows. */
  accent: ['#7C3AED', '#DB2777'] as GradientPair,
  /** Navy page hero band. */
  navy: ['#1A3A5C', '#2D6A9F'] as GradientPair,
  /** Slate admin hero band. */
  hero: [staticColors.heroStart, staticColors.heroMid] as GradientPair,
  success: ['#16A34A', '#15803D'] as GradientPair,
  danger: ['#EF4444', '#DC2626'] as GradientPair,
  /** Inactive call-to-action. */
  disabled: ['#9CA3AF', '#6B7280'] as GradientPair,
};

const darkGradients: typeof lightGradients = {
  ...lightGradients,
  // heroStart → heroMid is exactly the dark background → dark surface, so the band would vanish.
  hero: ['#1E293B', '#334155'],
};

/** Static gradients, for module-level use. `hero` must come from `useThemeGradients()` instead. */
export const gradients = lightGradients;

/** Reactive gradients following the light/dark toggle. Call inside a component body. */
export const useThemeGradients = () => useThemeStore((s) => (s.mode === 'dark' ? darkGradients : lightGradients));

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 999,
} as const;

export const typography = {
  h1: { fontSize: 26, fontWeight: '800' as const, letterSpacing: -0.5 },
  /** Title of a dashboard page (one size on every screen; h1 is kept for hero banners). */
  pageTitle: { fontSize: 22, fontWeight: '800' as const, letterSpacing: -0.3 },
  h2: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.3 },
  h3: { fontSize: 17, fontWeight: '700' as const },
  h4: { fontSize: 15, fontWeight: '600' as const },
  body: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  bodyBold: { fontSize: 14, fontWeight: '700' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
  captionBold: { fontSize: 12, fontWeight: '700' as const, lineHeight: 16 },
  tiny: { fontSize: 10, fontWeight: '600' as const },
};

/**
 * Elevation scale. Every tier has a downward offset and a soft blur (never a zero-offset halo), plus
 * the matching Android `elevation`. The tint is slate-900 (the palette's own dark) rather than pure
 * black. On the dark theme shadows barely read, so depth there comes from the surface steps
 * (background → surface → surfaceElevated) and hairline borders.
 */
const SHADOW_TINT = '#0F172A';

export const shadow = {
  /** Subtle lift: chips, secondary cards, inputs */
  sm: {
    shadowColor: SHADOW_TINT,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  /** Standard card resting on the page background */
  card: {
    shadowColor: SHADOW_TINT,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  /** Raised: sticky bars, popovers, floating buttons */
  md: {
    shadowColor: SHADOW_TINT,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
  /** Overlays: dialogs, sheets, hero blocks */
  hero: {
    shadowColor: SHADOW_TINT,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
  /** Bottom bar: the shadow is cast upwards onto the content */
  nav: {
    shadowColor: SHADOW_TINT,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 12,
  },
};

/** Smallest comfortable touch target (48dp Material, also covers iOS's 44pt). */
export const touchTarget = 48;

export const theme = { colors, spacing, radius, typography, shadow, gradients };
export default theme;

/**
 * Colours of a small status chip. Screens keep their light pastel palette (bg / border / text);
 * in dark mode a pastel block glares on a dark card, so it becomes a translucent wash of the
 * text colour with the pastel border colour as the (light) text.
 */
export const chipTone = (bg: string, border: string, color: string, isDark: boolean) =>
  isDark
    ? { box: { backgroundColor: `${color}33`, borderColor: `${color}80` }, text: border }
    : { box: { backgroundColor: bg, borderColor: border }, text: color };
