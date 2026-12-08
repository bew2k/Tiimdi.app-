/**
 * Map pins as layers (shared by the native map and the web preview), as in the web app:
 * plain dots with no names or prices. A venue with a deal is a white dot with an orange ring,
 * a venue without deals is a smaller grey dot, the tapped pin grows. Details appear in a card under the map.
 */
import type { CircleLayerSpecification, LineLayerSpecification } from '@maplibre/maplibre-react-native';

import type { Deal, MenuItem, Venue } from '@/api/types';

export type PinKind = 'deal' | 'quiet';

export interface PinProps {
  kind: PinKind;
  venueId: number;
  /** deal shown in the pin card; 0 for venues without deals */
  dealId: number;
  /** the tapped pin */
  sel: boolean;
  /** lower = drawn on top */
  rank: number;
}

export type PinCollection = GeoJSON.FeatureCollection<GeoJSON.Point, PinProps>;

export function buildPins(
  deals: (Deal & { dishHits: MenuItem[] })[],
  menuVenues: { venue: Venue; dishHits: MenuItem[] }[],
  quiet: Venue[],
  searching: boolean,
  selected: number | null,
): PinCollection {
  const seen = new Set<number>();
  const features: GeoJSON.Feature<GeoJSON.Point, PinProps>[] = [];
  const add = (lat: number, lon: number, p: Omit<PinProps, 'sel'>) =>
    features.push({
      type: 'Feature',
      id: features.length,
      properties: { ...p, sel: p.venueId === selected },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    });

  deals.forEach((d, i) => {
    if (seen.has(d.venue_id)) return; // one pin per venue: its best-ranked deal
    seen.add(d.venue_id);
    add(d.lat, d.lon, { kind: 'deal', venueId: d.venue_id, dealId: d.id, rank: i });
  });
  menuVenues.forEach(({ venue }, i) => {
    if (seen.has(venue.id)) return;
    seen.add(venue.id);
    add(venue.lat, venue.lon, { kind: 'quiet', venueId: venue.id, dealId: 0, rank: 200 + i });
  });
  if (!searching) {
    quiet.forEach((v, i) => {
      if (seen.has(v.id)) return;
      seen.add(v.id);
      add(v.lat, v.lon, { kind: 'quiet', venueId: v.id, dealId: 0, rank: 500 + i });
    });
  }
  return { type: 'FeatureCollection', features };
}

type Spec<T> = Omit<T, 'source'>;

const QUIET_RING = '#8a919c';
const isSel = ['==', ['get', 'sel'], true];
const isQuiet = ['==', ['get', 'kind'], 'quiet'];

/** Soft shadow under each dot. */
export const PIN_SHADOW: Spec<CircleLayerSpecification> = {
  id: 'pin-shadow',
  type: 'circle',
  layout: { 'circle-sort-key': ['-', 1000, ['get', 'rank']] as never },
  paint: {
    'circle-radius': ['case', isSel, 14, isQuiet, 7.5, 10] as never,
    'circle-color': 'rgba(0,0,0,0.35)',
    'circle-blur': 0.6,
    'circle-translate': [0, 1],
  },
};

/**
 * The dot: the stroke is drawn outside circle-radius, so a deal pin is 4 + 5 = 9 px (18 px across),
 * a quiet pin 3 + 3.5 (13 px) and the tapped pin 5 + 8 (26 px), the sizes of the web app.
 */
export function pinDot(ring: string, dark: boolean): Spec<CircleLayerSpecification> {
  return {
    id: 'pin-dot',
    type: 'circle',
    layout: { 'circle-sort-key': ['case', isSel, 2000, ['-', 1000, ['get', 'rank']]] as never },
    paint: {
      'circle-radius': ['case', isSel, 5, isQuiet, 3, 4] as never,
      'circle-color': dark ? '#1a1d22' : '#ffffff',
      'circle-stroke-width': ['case', isSel, 8, isQuiet, 3.5, 5] as never,
      'circle-stroke-color': ['case', isQuiet, QUIET_RING, ring] as never,
    },
  };
}

/** Transparent, larger circles so a finger can hit a pin (web preview; the native map has its own hitbox). */
export const PIN_HIT: Spec<CircleLayerSpecification> = {
  id: 'pin-hit',
  type: 'circle',
  paint: { 'circle-radius': 20, 'circle-color': '#000000', 'circle-opacity': 0.01 },
};

/** Dashed circle of the search radius. */
export function ringLine(dark: boolean): Spec<LineLayerSpecification> {
  return {
    id: 'ring-line',
    type: 'line',
    paint: {
      'line-color': dark ? '#a3a9b4' : '#6b7280',
      'line-width': 1.4,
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
