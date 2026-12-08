/**
 * Neutral palette from the web app (static/index.html, v0.26): white and light grey surfaces,
 * near-black text and ONE accent colour. Change ACCENT to recolour buttons, the active tab,
 * map pins and links; the dark-theme accent and the soft accent tints are derived from it.
 */
export const ACCENT = '#2563eb';

export interface Palette {
  dark: boolean;
  ink: string;
  mut: string;
  faint: string;
  line: string;
  bg: string;
  card: string;
  soft: string;
  soft2: string;
  /** the accent: primary buttons, active tab, selected chips, links */
  pri: string;
  onPri: string;
  /** soft accent tint behind accent text (active tab, picked option) */
  lav: string;
  /** ring of a map pin with a deal (orange, as in the web app) */
  pin: string;
  /** deal signal (discount badge, saved heart): kept apart from the accent, like the web app */
  acc: string;
  accSoft: string;
  /** deal signal text on accSoft */
  accText: string;
  red: string;
  ok: string;
  swOff: string;
  star: string;
  starBg: string;
  starText: string;
  /** category tile: background and line icon */
  tileBg: string;
  tileFg: string;
  shadow: string;
}

/** Mix a hex colour with another (0..1 of `b`). */
export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('');
}

const LIGHT: Palette = {
  dark: false,
  ink: '#15171c',
  mut: '#5d636e',
  faint: '#9298a2',
  line: '#ebedf0',
  bg: '#f5f6f8',
  card: '#ffffff',
  soft: '#f1f3f5',
  soft2: '#e5e8ec',
  pri: ACCENT,
  onPri: '#ffffff',
  lav: mix(ACCENT, '#ffffff', 0.9),
  pin: '#ea580c',
  acc: '#e5484d',
  accSoft: '#fdecec',
  accText: '#c4343a',
  red: '#d92d20',
  ok: '#15803d',
  swOff: '#d5d9df',
  star: '#d99a2b',
  starBg: '#fff4d6',
  starText: '#8a6100',
  tileBg: '#f1f3f5',
  tileFg: '#3d434d',
  shadow: 'rgba(16,24,40,0.08)',
};

const DARK: Palette = {
  dark: true,
  ink: '#f1f3f5',
  mut: '#a3a9b4',
  faint: '#747b87',
  line: '#2a2e35',
  bg: '#0e1013',
  card: '#1a1d22',
  soft: '#24282e',
  soft2: '#2e333a',
  pri: mix(ACCENT, '#ffffff', 0.25),
  onPri: '#ffffff',
  lav: mix('#1a1d22', ACCENT, 0.2),
  pin: '#fb923c',
  acc: '#ff6369',
  accSoft: '#3a1f22',
  accText: '#ff8a8f',
  red: '#ff8a80',
  ok: '#5ad08a',
  swOff: '#3a3f48',
  star: '#f2c94c',
  starBg: '#3a3220',
  starText: '#f2c94c',
  tileBg: '#24282e',
  tileFg: '#a3a9b4',
  shadow: 'rgba(0,0,0,0.45)',
};

/** Low-vision mode: muted text gets darker (or lighter on dark), lines get stronger. */
export function palette(dark: boolean, lowVision: boolean): Palette {
  const base = dark ? DARK : LIGHT;
  if (!lowVision) return base;
  return dark
    ? { ...base, mut: '#d0d4da', faint: '#a3a9b4', line: '#3a3f48' }
    : { ...base, mut: '#3a3f48', faint: '#5d636e', line: '#d5d9df', soft: '#eceef1' };
}
