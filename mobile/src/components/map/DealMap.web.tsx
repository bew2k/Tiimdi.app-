/**
 * Web preview map (`npx expo start --web`): MapLibre GL JS 4.7.1, the same version the web app ships
 * in static/vendor/maplibre, with the same layers as the native map (see layers.ts).
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import maplibregl, { type GeoJSONSource, type LayerSpecification, type Map as GLMap, type StyleSpecification } from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { ALMATY_BOUNDS, circle } from '@/lib/format';

import { ME_DOT, ME_HALO, PIN_DOT, PIN_HIT, PIN_SHADOW, type PinProps, mePoint, pinLabel, ringLine } from './layers';
import { STYLE_LIGHT, loadDarkStyle } from './style';
import type { DealMapHandle, DealMapProps } from './types';

const OUR_LAYERS = ['ring-line', 'me-halo', 'me-dot', 'pin-shadow', 'pin-dot', 'pin-hit', 'pin-label'];
const OUR_SOURCES = ['ring', 'me', 'pins'];
// shown in the dark theme while the darkened style downloads, so the light map never flashes
const BLANK_DARK: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#121a17' } }],
};

function overlay(map: GLMap, p: DealMapProps) {
  for (const id of OUR_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of OUR_SOURCES) if (map.getSource(id)) map.removeSource(id);
  map.addSource('ring', { type: 'geojson', data: circle(p.center.lat, p.center.lon, p.radius) });
  map.addSource('me', { type: 'geojson', data: mePoint(p.center.lat, p.center.lon) });
  map.addSource('pins', { type: 'geojson', data: p.pins });
  const add = (spec: object, source: string) => map.addLayer({ ...spec, source } as LayerSpecification);
  add(ringLine(p.dark), 'ring');
  add(ME_HALO, 'me');
  add(ME_DOT, 'me');
  add(PIN_SHADOW, 'pins');
  add(PIN_DOT, 'pins');
  add(PIN_HIT, 'pins');
  add(pinLabel(p.dark, p.lowVision), 'pins');
}

export const DealMap = forwardRef<DealMapHandle, DealMapProps>(function DealMap(props, ref) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GLMap | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const shown = useRef({ dark: props.dark, lowVision: props.lowVision });

  useEffect(() => {
    if (!box.current) return;
    const p = propsRef.current;
    const map = new maplibregl.Map({
      container: box.current,
      style: p.dark ? BLANK_DARK : STYLE_LIGHT,
      center: [p.center.lon, p.center.lat],
      zoom: 14.2,
      minZoom: 10,
      maxBounds: [
        [ALMATY_BOUNDS[0], ALMATY_BOUNDS[1]],
        [ALMATY_BOUNDS[2], ALMATY_BOUNDS[3]],
      ],
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    // some OpenFreeMap POI sprites are missing upstream: register an empty image so the console stays clean
    map.on('styleimagemissing', (e) => {
      if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    // a full style swap (theme change) drops our sources and layers: add them back every time
    map.on('style.load', () => overlay(map, propsRef.current));
    map.on('click', (e) => {
      const hit = map.queryRenderedFeatures(e.point, { layers: ['pin-hit', 'pin-label'] })[0];
      if (hit?.properties) propsRef.current.onPinPress(hit.properties as PinProps);
      else propsRef.current.onMapPress(e.lngLat.lat, e.lngLat.lng);
    });
    map.on('mouseenter', 'pin-hit', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pin-hit', () => (map.getCanvas().style.cursor = ''));
    if (p.dark) loadDarkStyle().then((s) => map.setStyle(s as StyleSpecification | string, { diff: false }));
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // theme or low-vision mode changed: new base style (dark) or new label sizes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const was = shown.current;
    shown.current = { dark: props.dark, lowVision: props.lowVision };
    if (was.dark !== props.dark) {
      if (props.dark) loadDarkStyle().then((s) => map.setStyle(s as StyleSpecification | string, { diff: false }));
      else map.setStyle(STYLE_LIGHT, { diff: false });
    } else if (was.lowVision !== props.lowVision && map.isStyleLoaded()) {
      overlay(map, propsRef.current);
    }
  }, [props.dark, props.lowVision]);

  useEffect(() => {
    const src = mapRef.current?.getSource('pins') as GeoJSONSource | undefined;
    src?.setData(props.pins);
  }, [props.pins]);

  useEffect(() => {
    const map = mapRef.current;
    (map?.getSource('ring') as GeoJSONSource | undefined)?.setData(circle(props.center.lat, props.center.lon, props.radius));
    (map?.getSource('me') as GeoJSONSource | undefined)?.setData(mePoint(props.center.lat, props.center.lon));
  }, [props.center.lat, props.center.lon, props.radius]);

  useImperativeHandle(ref, () => ({
    flyTo: (lat, lon, zoom) =>
      mapRef.current?.flyTo({
        center: [lon, lat],
        zoom,
        essential: true,
        padding: { top: propsRef.current.insets.top, bottom: propsRef.current.insets.bottom, left: 0, right: 0 },
      }),
  }));

  return (
    <View style={StyleSheet.absoluteFill}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
});
