const STORAGE_KEY = "gr55.defaultPatchTemplate";

/**
 * The GR-55's protocol has no init/default value for a patch — "New" only
 * makes sense once the app has a real byte template captured from the unit
 * (see GR55Service.captureDefaultTemplate). Persisted so it survives reloads.
 */
export function loadDefaultTemplate(): Uint8Array | undefined {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? base64ToBytes(raw) : undefined;
}

export function hasStoredDefaultTemplate(): boolean {
  return localStorage.getItem(STORAGE_KEY) != null;
}

export function storeDefaultTemplate(bytes: Uint8Array): void {
  localStorage.setItem(STORAGE_KEY, bytesToBase64(bytes));
}

export function clearDefaultTemplate(): void {
  localStorage.removeItem(STORAGE_KEY);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
