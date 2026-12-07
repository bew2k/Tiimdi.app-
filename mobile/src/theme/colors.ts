/** Palette "peach + pine" from the web app (static/index.html). */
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
  /** primary: pine in the light theme, peach in the dark theme */
  pri: string;
  onPri: string;
  lav: string;
  acc: string;
  accSoft: string;
  /** accent text (dark peach / brown) */
  accText: string;
  red: string;
  ok: string;
  swOff: string;
  brand: string;
  star: string;
  shadow: string;
}

const LIGHT: Palette = {
  dark: false,
  ink: '#1e2b27',
  mut: '#5c6862',
  faint: '#8d958f',
  line: '#efe7dc',
  bg: '#f6f2eb',
  card: '#ffffff',
  soft: '#f3ede4',
  soft2: '#e9e1d5',
  pri: '#1f4a41',
  onPri: '#ffffff',
  lav: '#e2ece7',
  acc: '#f4a26e',
  accSoft: '#fbe2cf',
  accText: '#8a3c17',
  red: '#b3261e',
  ok: '#2f7d5b',
  swOff: '#d9d1c4',
  brand: '#1f4a41',
  star: '#d99a2b',
  shadow: 'rgba(60,45,25,0.10)',
};

const DARK: Palette = {
  dark: true,
  ink: '#eef1ec',
  mut: '#a3b0a9',
  faint: '#7d8a84',
  line: '#2a3832',
  bg: '#121a17',
  card: '#1b2622',
  soft: '#24312c',
  soft2: '#2e3d37',
  pri: '#f4a26e',
  onPri: '#1b2622',
  lav: '#24352f',
  acc: '#f4a26e',
  accSoft: '#3b2a1f',
  accText: '#f7c9a6',
  red: '#ff9b94',
  ok: '#7fd0a8',
  swOff: '#3a4842',
  brand: '#1f4a41',
  star: '#e6b04a',
  shadow: 'rgba(0,0,0,0.40)',
};

/** Low-vision mode: muted text gets darker (or lighter on dark), lines get stronger. */
export function palette(dark: boolean, lowVision: boolean): Palette {
  const base = dark ? DARK : LIGHT;
  if (!lowVision) return base;
  return dark
    ? { ...base, mut: '#d2d9d4', faint: '#aab4ae', line: '#3c4c45' }
    : { ...base, mut: '#36423d', faint: '#525d57', line: '#d9cfc1', soft: '#ece4d7' };
}

/** Category tiles: soft tint + line icon colour (same pairs as the web app). */
export const CATEGORY_TINT: Record<string, [string, string]> = {
  canteen: ['#dde8d5', '#3f5a35'],
  fastfood: ['#f6d9cf', '#a4471b'],
  cafe: ['#e3ebe6', '#2f5e52'],
  bakery: ['#f7e7b4', '#7a5a12'],
  grocery: ['#dfe8ee', '#35596b'],
  coffee: ['#eadbc8', '#7a5532'],
};

/** Mix a hex colour with another (0..1 of `b`), used for dark-theme tiles. */
export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('');
}
