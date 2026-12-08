/**
 * Is this phone strong enough for 3D houses on the map? Old phones matter, so 3D is off when the
 * phone has little memory or is old. The web preview uses the same browser hints as the web app.
 */
import * as Device from 'expo-device';
import { Platform } from 'react-native';

const GB = 1024 * 1024 * 1024;

function check(): boolean {
  if (Platform.OS === 'web') {
    const nav = (typeof navigator !== 'undefined' ? navigator : {}) as { deviceMemory?: number; hardwareConcurrency?: number };
    return !((nav.deviceMemory && nav.deviceMemory <= 2) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4));
  }
  if (!Device.isDevice) return false; // emulators and simulators render the map in software
  if (Device.totalMemory != null && Device.totalMemory < 3.5 * GB) return false;
  if (Device.deviceYearClass != null && Device.deviceYearClass < 2019) return false;
  return true;
}

export const CAN_3D = check();

/** 3D houses appear only this close; below it the map stays flat. */
export const ZOOM_3D = 17.5;
