/**
 * Map styles from OpenFreeMap (free, no key), prepared like the web app does it:
 * - light theme: "liberty" (coloured), dark theme: "positron" darkened. The web app darkens positron with a
 *   CSS filter on the canvas (invert + hue-rotate 180° + brightness .9 + contrast .92); native maps have no
 *   CSS filters, so the same filter is applied to every colour of the style JSON instead;
 * - a calm map: shop, transport and other POI icons are hidden;
 * - flat at the start: 3D houses only when zoomed in close (ZOOM_3D) and only on capable phones (CAN_3D).
 */
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

import { CAN_3D, ZOOM_3D } from '@/lib/device';

export const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty';
export const STYLE_DARK = 'https://tiles.openfreemap.org/styles/positron';

type RGBA = [number, number, number, number];
type Layer = StyleSpecification['layers'][number];

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export function parseColor(s: string): RGBA | null {
  const v = s.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (m) return [+m[1], +m[2], +m[3], m[4] != null ? +m[4] : 1];
  m = /^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (m) return [...hslToRgb(+m[1], +m[2] / 100, +m[3] / 100), m[4] != null ? +m[4] : 1];
  return null;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** CSS `invert(1) hue-rotate(180deg) brightness(.9) contrast(.92)` on one colour. */
export function darken([r, g, b, a]: RGBA): RGBA {
  let [x, y, z] = [1 - r / 255, 1 - g / 255, 1 - b / 255];
  // hue-rotate(180deg) matrix from the Filter Effects spec (cos = -1, sin = 0)
  [x, y, z] = [
    clamp(-0.574 * x + 1.43 * y + 0.144 * z),
    clamp(0.426 * x + 0.43 * y + 0.144 * z),
    clamp(0.426 * x + 1.43 * y - 0.856 * z),
  ];
  [x, y, z] = [x, y, z].map((c) => clamp((clamp(c * 0.9) - 0.5) * 0.92 + 0.5));
  return [Math.round(x * 255), Math.round(y * 255), Math.round(z * 255), a];
}

function walk(v: unknown): unknown {
  if (typeof v === 'string') {
    const c = parseColor(v);
    if (!c) return v;
    const [r, g, b, a] = darken(c);
    return `rgba(${r},${g},${b},${+a.toFixed(3)})`;
  }
  if (Array.isArray(v)) return v.map(walk);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  return v;
}

export function darkenStyle(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.map((l) => ('paint' in l && l.paint ? { ...l, paint: walk(l.paint) } : l)) as Layer[] };
}

const HIDDEN = /^(poi|airport|aerialway)/;

/** Hide POI icons; 3D houses only from ZOOM_3D on capable phones, none at all on weak ones. */
export function calmStyle(style: StyleSpecification, allow3d: boolean): StyleSpecification {
  let layers = style.layers
    .filter((l) => !HIDDEN.test(l.id))
    .filter((l) => allow3d || l.type !== 'fill-extrusion')
    .map((l) => (l.type === 'fill-extrusion' ? ({ ...l, minzoom: Math.max(l.minzoom ?? 0, ZOOM_3D) } as Layer) : l));
  // positron has no 3D layer: add a light grey one, like the web app (it gets darkened with the rest)
  if (allow3d && !layers.some((l) => l.type === 'fill-extrusion') && style.sources.openmaptiles) {
    const at = layers.findIndex((l) => l.type === 'symbol');
    const houses = {
      id: 'building-3d',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: ZOOM_3D,
      paint: {
        'fill-extrusion-color': '#e4e7ec',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.8,
      },
    } as Layer;
    layers = at < 0 ? [...layers, houses] : [...layers.slice(0, at), houses, ...layers.slice(at)];
  }
  return { ...style, layers, ...(allow3d ? { light: { anchor: 'viewport', intensity: 0.25 } } : null) };
}

/** Shown while the real style downloads, so the other theme never flashes. */
export function blankStyle(dark: boolean): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {},
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': dark ? '#0e1013' : '#f2f3f0' } }],
  };
}

const cache: Partial<Record<'light' | 'dark', Promise<StyleSpecification | string>>> = {};

/** The prepared style for a theme; falls back to the plain URL if it cannot be downloaded. */
export function loadStyle(dark: boolean): Promise<StyleSpecification | string> {
  const key = dark ? 'dark' : 'light';
  const url = dark ? STYLE_DARK : STYLE_LIGHT;
  if (!cache[key]) {
    cache[key] = fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((s: StyleSpecification) => {
        const calm = calmStyle(s, CAN_3D);
        return dark ? darkenStyle(calm) : calm;
      })
      .catch(() => {
        delete cache[key];
        return url;
      });
  }
  return cache[key];
}
