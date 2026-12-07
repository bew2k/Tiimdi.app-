import * as Location from 'expo-location';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Deal, DealsResponse, RecommendResponse, SortKey, Venue } from '@/api/types';
import { setEventContext, track } from '@/lib/events';
import { ALMATY_CENTER, inAlmaty } from '@/lib/format';
import { type SearchResult, search } from '@/lib/search';
import { KEYS, getJSON, setJSON } from '@/lib/storage';

import { useSaved } from './saved';
import { useSettings } from './settings';

export interface Filters {
  category: string;
  dealType: string;
  maxPrice: number | null;
  radius: number;
  budget: number;
  sort: SortKey;
}

export const DEFAULT_FILTERS: Filters = { category: '', dealType: '', maxPrice: null, radius: 800, budget: 1200, sort: 'best' };

/** Everything the venue screen needs, from whichever list knows the venue. */
export interface VenueInfo {
  id: number;
  name: string;
  category: string;
  address: string | null;
  rating: number | null;
  hours: string | null;
  phone: string | null;
  verified: boolean;
  menuPhoto: string | null;
  lat: number;
  lon: number;
  distance_m: number | null;
}

export type LocateResult = 'found' | 'denied' | 'outside' | 'error';

interface DealsValue {
  me: { lat: number; lon: number };
  setPoint: (lat: number, lon: number) => void;
  /** asks for the location permission (explicit = the "find me" button) and moves the search point */
  locate: (explicit: boolean) => Promise<LocateResult | null>;
  filters: Filters;
  setFilters: (patch: Partial<Filters>) => void;
  resetFilters: () => void;
  filtersActive: boolean;
  query: string;
  setQuery: (q: string) => void;
  items: Deal[];
  venues: Venue[];
  ranker: 'formula' | 'ml';
  advice: { text: string; ai: boolean } | null;
  loading: boolean;
  /** last load failed (no connection) */
  failed: boolean;
  /** loaded at least once */
  loaded: boolean;
  load: () => Promise<void>;
  result: SearchResult;
  /** venues without deals, shown as grey pins */
  quiet: Venue[];
  venueInfo: (venueId: number) => VenueInfo | null;
  dealsOfVenue: (venueId: number) => Deal[];
  /** a request for the map to fly somewhere (venue "On map", assistant cards) */
  focus: { lat: number; lon: number; zoom: number; n: number } | null;
  focusOn: (lat: number, lon: number, zoom?: number) => void;
  mlLabels: Record<string, string>;
}

const Ctx = createContext<DealsValue | null>(null);

export function DealsProvider({ children }: { children: ReactNode }) {
  const { t, settings } = useSettings();
  const { saved } = useSaved();
  const [me, setMe] = useState(ALMATY_CENTER);
  const [filters, setFiltersState] = useState<Filters>(DEFAULT_FILTERS);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Deal[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [ranker, setRanker] = useState<'formula' | 'ml'>('formula');
  const [advice, setAdvice] = useState<{ text: string; ai: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [focus, setFocus] = useState<DealsValue['focus']>(null);
  const [mlLabels, setMlLabels] = useState<{ ru: Record<string, string>; en: Record<string, string> }>({ ru: {}, en: {} });
  const loadId = useRef(0);
  const viewed = useRef('');

  const load = useCallback(async () => {
    const id = ++loadId.current;
    setLoading(true);
    const base = { lat: me.lat, lon: me.lon, radius: filters.radius };
    setEventContext({ ...base, budget: filters.budget });
    const [deals, rec, vs] = await Promise.all([
      api<DealsResponse>('/deals/nearby', {
        query: {
          ...base,
          category: filters.category,
          max_price: filters.maxPrice,
          deal_type: filters.dealType,
          sort: filters.sort,
          limit: 50,
          budget: filters.budget,
        },
      }),
      api<RecommendResponse>('/recommend', { query: { ...base, budget: filters.budget } }),
      api<{ items: Venue[] }>('/venues/nearby', { query: base }),
    ]);
    if (id !== loadId.current) return;
    setLoading(false);
    if (!deals.ok || !deals.data) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setLoaded(true);
    setItems(deals.data.items);
    setRanker(deals.data.ranker ?? 'formula');
    setVenues(vs.data?.items ?? []);
    setAdvice(rec.data?.advice ? { text: rec.data.advice, ai: rec.data.advice_source === 'ai' } : null);
    // impressions of the top 5 for the ranking model, once per distinct list
    const top = deals.data.items.slice(0, 5);
    const key = top.map((d) => d.id).join(',');
    if (key && key !== viewed.current) {
      viewed.current = key;
      top.forEach((d, i) => track('view', d, i));
    }
  }, [me, filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api<{ labels?: Record<string, string>; labels_en?: Record<string, string> }>('/ml/model').then((r) => {
      if (r.data) setMlLabels({ ru: r.data.labels ?? {}, en: r.data.labels_en ?? r.data.labels ?? {} });
    });
  }, []);

  const setFilters = useCallback((patch: Partial<Filters>) => setFiltersState((f) => ({ ...f, ...patch })), []);
  const resetFilters = useCallback(() => setFiltersState(DEFAULT_FILTERS), []);
  const setPoint = useCallback((lat: number, lon: number) => setMe({ lat, lon }), []);
  const focusOn = useCallback((lat: number, lon: number, zoom = 16) => setFocus((f) => ({ lat, lon, zoom, n: (f?.n ?? 0) + 1 })), []);

  const locate = useCallback(
    async (explicit: boolean): Promise<LocateResult | null> => {
      try {
        let perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted') {
          // ask once on the first start, and every time the person taps "find me"
          const asked = await getJSON<boolean>(KEYS.geoAsked, false);
          if (!explicit && (asked || !perm.canAskAgain)) return null;
          await setJSON(KEYS.geoAsked, true);
          if (!perm.canAskAgain) return 'denied';
          perm = await Location.requestForegroundPermissionsAsync();
          if (perm.status !== 'granted') return explicit ? 'denied' : null;
        }
        const pos =
          (await Location.getLastKnownPositionAsync({ maxAge: 120000 })) ??
          (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        const { latitude: lat, longitude: lon } = pos.coords;
        if (!inAlmaty(lat, lon)) return explicit ? 'outside' : null;
        setMe({ lat, lon });
        setFocus((f) => ({ lat, lon, zoom: 14.2, n: (f?.n ?? 0) + 1 }));
        return 'found';
      } catch {
        return explicit ? 'error' : null;
      }
    },
    [],
  );

  const categoryLabel = useCallback((c: string) => (['canteen', 'fastfood', 'cafe', 'bakery', 'grocery', 'coffee'].includes(c) ? t(c as 'cafe') : ''), [t]);

  const result = useMemo(
    () => search(query, items, venues, { maxPrice: filters.maxPrice, category: filters.category, dealType: filters.dealType, categoryLabel }),
    [query, items, venues, filters.maxPrice, filters.category, filters.dealType, categoryLabel],
  );

  const quiet = useMemo(
    () => (filters.maxPrice || filters.dealType ? [] : venues.filter((v) => !v.active_deals && (!filters.category || v.category === filters.category))),
    [venues, filters.maxPrice, filters.dealType, filters.category],
  );

  const venueInfo = useCallback(
    (venueId: number): VenueInfo | null => {
      const v = venues.find((x) => x.id === venueId);
      if (v)
        return {
          id: v.id, name: v.name, category: v.category, address: v.address, rating: v.rating, hours: v.hours, phone: v.phone,
          verified: v.verified, menuPhoto: v.menu_photo_url, lat: v.lat, lon: v.lon, distance_m: Math.round(v.distance_m),
        };
      const d = items.find((x) => x.venue_id === venueId) ?? Object.values(saved).find((x) => x.venue_id === venueId);
      if (d)
        return {
          id: d.venue_id, name: d.venue_name, category: d.category, address: d.address, rating: d.rating, hours: d.venue_hours,
          phone: d.venue_phone, verified: d.venue_verified, menuPhoto: d.venue_menu_photo, lat: d.lat, lon: d.lon, distance_m: d.distance_m ?? null,
        };
      return null;
    },
    [venues, items, saved],
  );

  const dealsOfVenue = useCallback(
    (venueId: number) => {
      const here = items.filter((d) => d.venue_id === venueId);
      return here.length ? here : Object.values(saved).filter((d) => d.venue_id === venueId && !d.ended);
    },
    [items, saved],
  );

  const filtersActive = !!(filters.category || filters.dealType || filters.maxPrice);

  const value = useMemo<DealsValue>(
    () => ({
      me, setPoint, locate, filters, setFilters, resetFilters, filtersActive, query, setQuery, items, venues, ranker, advice,
      loading, failed, loaded, load, result, quiet, venueInfo, dealsOfVenue, focus, focusOn,
      mlLabels: settings.lang === 'en' ? mlLabels.en : mlLabels.ru,
    }),
    [me, setPoint, locate, filters, setFilters, resetFilters, filtersActive, query, items, venues, ranker, advice, loading, failed, loaded, load,
      result, quiet, venueInfo, dealsOfVenue, focus, focusOn, mlLabels, settings.lang],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDeals(): DealsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDeals outside DealsProvider');
  return v;
}
