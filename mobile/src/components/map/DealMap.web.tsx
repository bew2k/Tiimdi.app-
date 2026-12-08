/**
 * Web preview map (`npx expo start --web`): MapLibre GL JS 4.7.1, the same version the web app ships
 * in static/vendor/maplibre, with the same styles and layers as the native map (see style.ts, layers.ts).
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import maplibregl, { type GeoJSONSource, type LayerSpecification, type Map as GLMap, type StyleSpecification } from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { CAN_3D, ZOOM_3D } from '@/lib/device';
import { ALMATY_BOUNDS, circle } from '@/lib/format';
import { useSettings } from '@/state/settings';

import { ME_DOT, ME_HALO, PIN_HIT, PIN_SHADOW, type PinProps, mePoint, pinDot, ringLine } from './layers';
import { blankStyle, loadStyle } from './style';
import type { DealMapHandle, DealMapProps } from './types';

const OUR_LAYERS = ['ring-line', 'me-halo', 'me-dot', 'pin-shadow', 'pin-dot', 'pin-hit'];
const OUR_SOURCES = ['ring', 'me', 'pins'];

type Props = DealMapProps & { pinColor: string };

function overlay(map: GLMap, p: Props) {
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
  add(pinDot(p.pinColor, p.dark), 'pins');
  add(PIN_HIT, 'pins');
}

export const DealMap = forwardRef<DealMapHandle, DealMapProps>(function DealMap(outer, ref) {
  const { c } = useSettings();
  const props: Props = { ...outer, pinColor: c.pin };
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GLMap | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const shownDark = useRef(props.dark);

  useEffect(() => {
    if (!box.current) return;
    const p = propsRef.current;
    const map = new maplibregl.Map({
      container: box.current,
      style: blankStyle(p.dark) as unknown as StyleSpecification,
      center: [p.center.lon, p.center.lat],
      zoom: 14.6,
      pitch: 0,
      minZoom: 10,
      maxPitch: 60,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxBounds: [
        [ALMATY_BOUNDS[0], ALMATY_BOUNDS[1]],
        [ALMATY_BOUNDS[2], ALMATY_BOUNDS[3]],
      ],
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    // some OpenFreeMap sprites are missing upstream: register an empty image so the console stays clean
    map.on('styleimagemissing', (e) => {
      if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    // a full style swap (theme change) drops our sources and layers: add them back every time
    map.on('style.load', () => overlay(map, propsRef.current));
    // flat at the start; tilt for the 3D houses only when zoomed in close on a capable device
    map.on('zoomend', () => {
      const need = CAN_3D && map.getZoom() >= ZOOM_3D;
      if (map.getPitch() > 0 !== need) map.easeTo({ pitch: need ? 45 : 0, duration: 600 });
    });
    map.on('click', (e) => {
      const hit = map.queryRenderedFeatures(e.point, { layers: ['pin-hit'] })[0];
      if (hit?.properties) propsRef.current.onPinPress(hit.properties as PinProps);
      else propsRef.current.onMapPress(e.lngLat.lat, e.lngLat.lng);
    });
    map.on('mouseenter', 'pin-hit', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pin-hit', () => (map.getCanvas().style.cursor = ''));
    loadStyle(p.dark).then((s) => map.setStyle(s as StyleSpecification | string, { diff: false }));
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // theme changed: a new base style (the overlay is added again on 'style.load')
  useEffect(() => {
    const map = mapRef.current;
    if (!map || shownDark.current === props.dark) return;
    shownDark.current = props.dark;
    loadStyle(props.dark).then((s) => map.setStyle(s as StyleSpecification | string, { diff: false }));
  }, [props.dark]);

  useEffect(() => {
    (mapRef.current?.getSource('pins') as GeoJSONSource | undefined)?.setData(props.pins);
  }, [props.pins]);

  useEffect(() => {
    const map = mapRef.current;
    (map?.getSource('ring') as GeoJSONSource | undefined)?.setData(circle(props.center.lat, props.center.lon, props.radius));
    (map?.getSource('me') as GeoJSONSource | undefined)?.setData(mePoint(props.center.lat, props.center.lon));
  }, [props.center.lat, props.center.lon, props.radius]);

  // keep the map credits above the pin card
  useEffect(() => {
    box.current?.querySelectorAll<HTMLElement>('.maplibregl-ctrl-bottom-left, .maplibregl-ctrl-bottom-right').forEach((el) => {
      el.style.bottom = `${props.insets.bottom}px`;
    });
  }, [props.insets.bottom]);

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
