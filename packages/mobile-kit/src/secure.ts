import * as SecureStore from "expo-secure-store";

/** Small secrets on the phone: tokens and the installation id, in the iOS keychain / Android keystore. */
export const secure = {
  get: (key: string) => SecureStore.getItemAsync(key),
  // Readable after the first unlock, so background tasks can use the session; never leaves this device.
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};

export const KEYS = { tokens: "pi.tokens", installation: "pi.installation", fresh: "pi.fresh-sign-in" };
