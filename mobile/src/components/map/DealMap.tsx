/**
 * Native map (iOS / Android): MapLibre Native through @maplibre/maplibre-react-native.
 * The web preview uses DealMap.web.tsx (MapLibre GL JS) with the same layers.
 *
 * MapLibre is a native module, so it is missing in Expo Go: there the screen shows a short note and
 * the rest of the app keeps working. Development and store builds include it (see mobile/README.md).
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type * as MapLibre from '@maplibre/maplibre-react-native';

import { Txt } from '@/components/ui';
import { CAN_3D, ZOOM_3D } from '@/lib/device';
import { ALMATY_BOUNDS, circle } from '@/lib/format';
import { useSettings } from '@/state/settings';

import { ME_DOT, ME_HALO, PIN_SHADOW, type PinProps, mePoint, pinDot, ringLine } from './layers';
import { blankStyle, loadStyle } from './style';
import type { DealMapHandle, DealMapProps } from './types';

type MapLibreModule = typeof MapLibre;

function loadMapLibre(): MapLibreModule | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null; // Expo Go
  try {
    return require('@maplibre/maplibre-react-native') as MapLibreModule;
  } catch {
    return null;
  }
}

const ML = loadMapLibre();

export const DealMap = forwardRef<DealMapHandle, DealMapProps>(function DealMap(props, ref) {
  if (!ML) return <NoMapModule />;
  return <NativeMap {...props} ml={ML} ref={ref} />;
});

const NativeMap = forwardRef<DealMapHandle, DealMapProps & { ml: MapLibreModule }>(function NativeMap(
  { ml, center, radius, pins, dark, onPinPress, onMapPress, insets },
  ref,
) {
  const { Map, Camera, GeoJSONSource, Layer } = ml;
  const { c } = useSettings();
  const cam = useRef<MapLibre.CameraRef>(null);
  const [style, setStyle] = useState<string | MapLibre.StyleSpecification>(() => blankStyle(dark));
  const [initial] = useState(center);
  const tilted = useRef(false);

  useEffect(() => {
    let alive = true;
    loadStyle(dark).then((s) => alive && setStyle(s));
    return () => {
      alive = false;
    };
  }, [dark]);

  // flat map at the start; tilt to show 3D houses only when zoomed in close (and only on capable phones)
  const onRegion = (e: { nativeEvent: MapLibre.ViewStateChangeEvent }) => {
    if (!CAN_3D) return;
    const need = e.nativeEvent.zoom >= ZOOM_3D;
    if (need === tilted.current) return;
    tilted.current = need;
    cam.current?.easeTo({ center: e.nativeEvent.center, pitch: need ? 45 : 0, duration: 600 });
  };

  useImperativeHandle(ref, () => ({
    flyTo: (lat, lon, zoom) =>
      cam.current?.flyTo({ center: [lon, lat], zoom, duration: 900, padding: { top: insets.top, bottom: insets.bottom, left: 0, right: 0 } }),
  }));

  const ring = useMemo(() => circle(center.lat, center.lon, radius), [center.lat, center.lon, radius]);
  const me = useMemo(() => mePoint(center.lat, center.lon), [center.lat, center.lon]);
  const dot = useMemo(() => pinDot(c.pin, dark), [c.pin, dark]);
  const ringSpec = useMemo(() => ringLine(dark), [dark]);

  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={style}
      logo={false}
      compass={false}
      touchRotate={false}
      touchPitch={false}
      attributionPosition={{ bottom: insets.bottom - 6, left: 10 }}
      onRegionDidChange={onRegion}
      onPress={(e) => onMapPress(e.nativeEvent.lngLat[1], e.nativeEvent.lngLat[0])}
    >
      <Camera ref={cam} initialViewState={{ center: [initial.lon, initial.lat], zoom: 14.6, pitch: 0 }} minZoom={10} maxBounds={ALMATY_BOUNDS} />
      <GeoJSONSource id="ring" data={ring}>
        <Layer {...ringSpec} source="ring" />
      </GeoJSONSource>
      <GeoJSONSource id="me" data={me}>
        <Layer {...ME_HALO} source="me" />
        <Layer {...ME_DOT} source="me" />
      </GeoJSONSource>
      <GeoJSONSource
        id="pins"
        data={pins}
        onPress={(e) => {
          e.stopPropagation();
          const f = e.nativeEvent.features.find((x) => x.properties && 'venueId' in x.properties);
          if (f) onPinPress(f.properties as PinProps);
        }}
      >
        <Layer {...PIN_SHADOW} source="pins" />
        <Layer {...dot} source="pins" />
      </GeoJSONSource>
    </Map>
  );
});

function NoMapModule() {
  const { c, t } = useSettings();
  return (
    <View style={[StyleSheet.absoluteFill, styles.fallback, { backgroundColor: c.soft2 }]}>
      <View style={[styles.note, { backgroundColor: c.card }]}>
        <Txt w="xb" size={16} style={{ textAlign: 'center' }}>
          {t('map_native_title')}
        </Txt>
        <Txt w="sb" size={13} color={c.mut} style={{ textAlign: 'center', marginTop: 6 }} lh={1.4}>
          {t('map_native_text')}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  note: { borderRadius: 24, padding: 18, maxWidth: 360 },
});
