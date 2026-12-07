/**
 * Deal pins as map layers (shared by the native map and the web preview):
 * a white dot with a coloured ring and a two-line label "venue / price · −X%".
 * MapLibre hides labels that collide, so the map stays readable when venues are close together.
 */
import type { CircleLayerSpecification, LineLayerSpecification, SymbolLayerSpecification } from '@maplibre/maplibre-react-native';

import type { Deal, MenuItem, Venue } from '@/api/types';

export type PinKind = 'top' | 'deal' | 'box' | 'hh' | 'quiet';

export interface PinProps {
  kind: PinKind;
  venueId: number;
  /** deal to open the venue on; 0 for venues without deals */
  dealId: number;
  name: string;
  sub: string;
  /** lower = more important label */
  rank: number;
}

export type PinCollection = GeoJSON.FeatureCollection<GeoJSON.Point, PinProps>;

export function buildPins(
  deals: (Deal & { dishHits: MenuItem[] })[],
  menuVenues: { venue: Venue; dishHits: MenuItem[] }[],
  quiet: Venue[],
  searching: boolean,
): PinCollection {
  const seen = new Set<number>();
  const features: GeoJSON.Feature<GeoJSON.Point, PinProps>[] = [];
  const add = (lat: number, lon: number, p: PinProps) =>
    features.push({ type: 'Feature', id: features.length, properties: p, geometry: { type: 'Point', coordinates: [lon, lat] } });

  deals.forEach((d, i) => {
    if (seen.has(d.venue_id)) return; // one pin per venue: its best-ranked deal
    seen.add(d.venue_id);
    const kind: PinKind = i === 0 ? 'top' : d.deal_type === 'surprise_box' ? 'box' : d.deal_type === 'happy_hour' ? 'hh' : 'deal';
    // the map fonts (OpenFreeMap Noto Sans) have no tenge sign, so map labels show the bare price
    const sub = `${d.price}${d.discount_pct ? ` · −${d.discount_pct}%` : ''}`;
    add(d.lat, d.lon, { kind, venueId: d.venue_id, dealId: d.id, name: d.venue_name, sub, rank: i });
  });
  menuVenues.forEach(({ venue, dishHits }, i) => {
    if (seen.has(venue.id)) return;
    seen.add(venue.id);
    add(venue.lat, venue.lon, { kind: 'quiet', venueId: venue.id, dealId: 0, name: venue.name, sub: `${dishHits[0]?.price ?? ''}`, rank: 200 + i });
  });
  if (!searching) {
    quiet.forEach((v, i) => {
      if (seen.has(v.id)) return;
      seen.add(v.id);
      add(v.lat, v.lon, { kind: 'quiet', venueId: v.id, dealId: 0, name: v.name, sub: '', rank: 500 + i });
    });
  }
  return { type: 'FeatureCollection', features };
}

const RING_COLOR: Record<PinKind, string> = { top: '#1f4a41', deal: '#e0824a', box: '#1f4a41', hh: '#d99a2b', quiet: '#6f8f84' };
const kindMatch = ['match', ['get', 'kind'], 'top', RING_COLOR.top, 'deal', RING_COLOR.deal, 'box', RING_COLOR.box, 'hh', RING_COLOR.hh, RING_COLOR.quiet];

type Spec<T> = Omit<T, 'source'>;

export const PIN_SHADOW: Spec<CircleLayerSpecification> = {
  id: 'pin-shadow',
  type: 'circle',
  paint: {
    'circle-radius': ['case', ['==', ['get', 'kind'], 'top'], 13, 10],
    'circle-color': 'rgba(0,0,0,0.35)',
    'circle-blur': 0.7,
    'circle-translate': [0, 1],
  },
};

export const PIN_DOT: Spec<CircleLayerSpecification> = {
  id: 'pin-dot',
  type: 'circle',
  layout: { 'circle-sort-key': ['-', 1000, ['get', 'rank']] },
  paint: {
    'circle-radius': ['case', ['==', ['get', 'kind'], 'top'], 6, 3],
    'circle-color': ['case', ['==', ['get', 'kind'], 'top'], '#f4a26e', '#ffffff'],
    'circle-stroke-width': 5,
    'circle-stroke-color': kindMatch as never,
  },
};

/** Transparent, larger circles so a finger can hit a pin (web preview; the native map has its own 44 px hitbox). */
export const PIN_HIT: Spec<CircleLayerSpecification> = {
  id: 'pin-hit',
  type: 'circle',
  paint: { 'circle-radius': 20, 'circle-color': '#000000', 'circle-opacity': 0.01 },
};

export function pinLabel(dark: boolean, lowVision: boolean): Spec<SymbolLayerSpecification> {
  return {
    id: 'pin-label',
    type: 'symbol',
    layout: {
      'text-field': [
        'format',
        ['get', 'name'],
        {},
        ['case', ['==', ['get', 'sub'], ''], '', '\n'],
        {},
        ['get', 'sub'],
        { 'text-color': dark ? '#f7b98e' : '#a4471b', 'font-scale': 0.92 },
      ] as never,
      'text-font': ['Noto Sans Bold'],
      'text-size': lowVision ? 15 : 13,
      'text-variable-anchor': ['left', 'right'],
      'text-radial-offset': 0.9,
      'text-justify': 'auto',
      'text-max-width': 12,
      'text-line-height': 1.15,
      'symbol-sort-key': ['get', 'rank'],
      'text-padding': 3,
    },
    paint: {
      'text-color': dark ? '#eef1ec' : '#1e2b27',
      'text-halo-color': dark ? '#121a17' : '#ffffff',
      'text-halo-width': 1.6,
    },
  };
}

export function ringLine(dark: boolean): Spec<LineLayerSpecification> {
  return {
    id: 'ring-line',
    type: 'line',
    paint: {
      'line-color': dark ? '#f4a26e' : '#1f4a41',
      'line-width': 1.6,
      'line-opacity': 0.55,
      'line-dasharray': [2, 2],
    },
  };
}

export const ME_HALO: Spec<CircleLayerSpecification> = {
  id: 'me-halo',
  type: 'circle',
  paint: { 'circle-radius': 16, 'circle-color': '#3a6ee8', 'circle-opacity': 0.18 },
};

export const ME_DOT: Spec<CircleLayerSpecification> = {
  id: 'me-dot',
  type: 'circle',
  paint: { 'circle-radius': 7, 'circle-color': '#3a6ee8', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
};

export function mePoint(lat: number, lon: number): GeoJSON.Feature<GeoJSON.Point> {
  return { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } };
}
