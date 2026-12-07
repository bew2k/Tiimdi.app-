import type { Lang } from '@/i18n/strings';

export const ALMATY_CENTER = { lat: 43.2352, lon: 76.9094 };
/** Almaty, Kaskelen, Talgar and surroundings: [west, south, east, north] */
export const ALMATY_BOUNDS: [number, number, number, number] = [76.45, 42.95, 77.4, 43.55];

export function inAlmaty(lat: number, lon: number): boolean {
  const [w, s, e, n] = ALMATY_BOUNDS;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

export const price = (n: number | null | undefined) => (n == null ? '–' : `${n.toLocaleString('ru-RU').replace(/,/g, ' ')} ₸`);

/** "Осталось 2ч 15м" for surprise boxes and happy hours; empty when there is no end time. */
export function timeLeft(endsAt: string | null, h: string, m: string): string {
  if (!endsAt) return '';
  const ms = new Date(endsAt).getTime() - Date.now();
  if (!(ms > 0)) return '';
  const mins = Math.floor(ms / 60000);
  const hh = Math.floor(mins / 60);
  return hh > 0 ? `${hh} ${h} ${mins % 60} ${m}` : `${mins % 60} ${m}`;
}

/** Open now by "09:00-21:00" in Almaty time (UTC+5); null when the hours cannot be read. */
export function isOpenNow(hours: string | null | undefined): boolean | null {
  const m = /(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})/.exec(hours || '');
  if (!m) return null;
  const now = new Date();
  const almatyMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 5 * 60) % (24 * 60);
  const a = +m[1] * 60 + +m[2];
  const b = +m[3] * 60 + +m[4];
  return a <= b ? almatyMinutes >= a && almatyMinutes < b : almatyMinutes >= a || almatyMinutes < b;
}

export function localeOf(lang: Lang): string {
  return lang === 'kk' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU';
}

export function shortDate(iso: string, lang: Lang): string {
  try {
    return new Date(iso).toLocaleDateString(localeOf(lang));
  } catch {
    return iso.slice(0, 10);
  }
}

export const isEnded = (d: { status?: string; ends_at?: string | null }) =>
  (d.status != null && d.status !== 'active') || (!!d.ends_at && new Date(d.ends_at).getTime() < Date.now());

/** Circle polygon around a point, for the search-radius ring on the map. */
export function circle(lat: number, lon: number, r: number, n = 64): GeoJSON.Feature<GeoJSON.Polygon> {
  const pts: [number, number][] = [];
  const dLat = r / 111320;
  const dLon = r / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    pts.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } };
}
