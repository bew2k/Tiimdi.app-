import type { PinCollection, PinProps } from './layers';

export interface DealMapProps {
  /** the search point (your location or a point you tapped) */
  center: { lat: number; lon: number };
  radius: number;
  pins: PinCollection;
  dark: boolean;
  lowVision: boolean;
  onPinPress: (pin: PinProps) => void;
  onMapPress: (lat: number, lon: number) => void;
  /** space taken by the search bar and the tab bar, so flyTo centres in the visible part */
  insets: { top: number; bottom: number };
}

export interface DealMapHandle {
  flyTo: (lat: number, lon: number, zoom: number) => void;
}
