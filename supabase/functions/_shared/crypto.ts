const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string, label: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error(`Invalid base64url encoding in ${label}`);
  }
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importAesGcmKey(keyBase64: string): Promise<CryptoKey> {
  if (!keyBase64 || typeof keyBase64 !== "string") {
    throw new Error("Missing encryption key");
  }
  const normalized = keyBase64.trim().replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const keyBytes = fromBase64Url(normalized, "encryption key");
  if (keyBytes.length !== 32) {
    throw new Error(`Invalid encryption key length: expected 32 bytes, got ${keyBytes.length}`);
  }
  return await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts an Instagram token using AES-256-GCM with a random 12-byte IV
 * and `storeId` UTF-8 bytes bound as Additional Authenticated Data (AAD).
 */
export async function encryptToken(
  plaintext: string,
  storeId: string,
  keyBase64: string,
): Promise<string> {
  if (!plaintext) {
    throw new Error("Plaintext token must not be empty");
  }
  if (!storeId) {
    throw new Error("storeId must not be empty for AAD binding");
  }

  const key = await importAesGcmKey(keyBase64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(storeId);
  const data = encoder.encode(plaintext);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
    key,
    data,
  );

  const encryptedBytes = new Uint8Array(encryptedBuffer);
  return `v1:${toBase64Url(iv)}:${toBase64Url(encryptedBytes)}`;
}

/**
 * Decrypts a `v1:<iv>:<ciphertext+tag>` token and verifies `storeId` AAD.
 */
export async function decryptToken(
  ciphertext: string,
  storeId: string,
  keyBase64: string,
): Promise<string> {
  if (!ciphertext || typeof ciphertext !== "string") {
    throw new Error("Malformed ciphertext: expected non-empty string");
  }
  if (!storeId) {
    throw new Error("storeId must not be empty for AAD verification");
  }

  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed ciphertext format: expected v1:<iv>:<ciphertext>");
  }

  const [version, ivB64u, payloadB64u] = parts;
  if (version !== "v1") {
    throw new Error(`Unsupported token key version: ${version}`);
  }

  const iv = fromBase64Url(ivB64u, "IV");
  if (iv.length !== 12) {
    throw new Error(`Malformed IV length: expected 12 bytes, got ${iv.length}`);
  }

  const payload = fromBase64Url(payloadB64u, "ciphertext");
  if (payload.length < 16) {
    throw new Error("Malformed ciphertext: missing GCM authentication tag");
  }

  const key = await importAesGcmKey(keyBase64);
  const aad = encoder.encode(storeId);

  try {
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
      key,
      payload,
    );
    return decoder.decode(decryptedBuffer);
  } catch {
    throw new Error(
      "Token decryption failed: invalid key, corrupted ciphertext, or store_id AAD mismatch",
    );
  }
}

/**
 * Constant-time string comparison for secrets and hex digests.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}
