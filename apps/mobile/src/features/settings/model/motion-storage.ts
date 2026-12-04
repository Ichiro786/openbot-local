import * as SecureStore from "expo-secure-store";
import { writesInOrder } from "@/shared/lib/writes-in-order";
import {
  decodeMotionPreferences,
  MOTION_PREFERENCE_NAMES,
  type MotionPreference,
  useMotionPreferences,
} from "./motion";

const key = "openbot.mobile.motion.v1";

function storedValue(): string {
  const state = useMotionPreferences.getState();
  return JSON.stringify(Object.fromEntries(MOTION_PREFERENCE_NAMES.map((name) => [name, state[name]])));
}

let pendingMotion: Promise<void> | null = null;

export function loadMotionPreferences(): Promise<void> {
  if (useMotionPreferences.getState().ready) return Promise.resolve();
  if (pendingMotion) return pendingMotion;
  pendingMotion = (async () => {
    try {
      const stored = await SecureStore.getItemAsync(key);
      if (!useMotionPreferences.getState().ready) useMotionPreferences.setState(decodeMotionPreferences(stored));
    } finally {
      useMotionPreferences.setState({ ready: true });
      pendingMotion = null;
    }
  })();
  return pendingMotion;
}

const write = writesInOrder(key);

export function saveMotionPreference(name: MotionPreference, enabled: boolean): Promise<void> {
  if (!useMotionPreferences.getState().ready) return Promise.resolve();
  useMotionPreferences.setState({ [name]: enabled });
  return write(storedValue);
}
