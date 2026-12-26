import type { Command, Reply, Seat } from "./protocol";

export type Pass = Seat & {
  code: string;
  invite: string;
  publicKey: string;
  privateKey: string;
};
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function call(command: Command): Promise<Reply> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), command.action === "sync" ? 9000 : 25000);
  try {
    const response = await fetch("/api/booth", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.now !== "number") {
      throw new RequestError(data?.error || "The booth is unavailable. Please try again.", response.status);
    }
    return data;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError("Couldn’t reach the booth. Check your connection and try again.", 0);
  } finally {
    clearTimeout(timeout);
  }
}

function base64(data: Uint8Array) {
  let result = "";
  for (let i = 0; i < data.length; i += 8192) result += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(result);
}
function bytes(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
function urlSafe(data: Uint8Array) {
  return base64(data).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// Each digit has the same probability, including a leading zero.
function newCode() {
  let code = "";
  while (code.length < 8) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    if (byte < 250) code += byte % 10;
  }
  return code;
}

const algorithm = { name: "ECDH", namedCurve: "P-256" } as const;

// The short code is only a rendezvous mechanism. A fresh, unrelated key pair
// protects the photos, signaling and previews, even when a code is reused.
export async function makePass(role: Seat["role"], code = newCode()): Promise<Pass> {
  if (!/^\d{8}$/.test(code)) throw new Error("Enter the 8 digits from your partner.");
  const encoder = new TextEncoder();
  const input = await crypto.subtle.importKey("raw", encoder.encode(code), "PBKDF2", false, ["deriveBits"]);
  const id = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: encoder.encode("milina.room.v2"),
        hash: "SHA-256",
        iterations: 120_000,
      },
      input,
      384,
    ),
  );
  const keys = await crypto.subtle.generateKey(algorithm, true, ["deriveKey"]);
  return {
    room: urlSafe(id.subarray(0, 16)),
    token: urlSafe(crypto.getRandomValues(new Uint8Array(32))),
    role,
    code,
    invite: urlSafe(id.subarray(16)),
    publicKey: base64(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey))),
    privateKey: base64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey))),
  };
}

export async function mediaKey(pass: Pass, peerKey: string) {
  const local = await crypto.subtle.importKey("pkcs8", bytes(pass.privateKey), algorithm, false, [
    "deriveKey",
  ]);
  const peer = await crypto.subtle.importKey("raw", bytes(peerKey), algorithm, false, []);
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: peer },
    local,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Never include a Pass or the raw code in URLs, logs or requests.
export function credentials(pass: Pass): Seat {
  const { room, role, token } = pass;
  return { room, role, token };
}

const storage = "milina:active:v2";
export function restore(): Pass | undefined {
  try {
    const saved = sessionStorage.getItem(storage);
    if (saved) return JSON.parse(saved);
  } catch {
    /* Storage can be unavailable in a private browser. */
  }
}
export function remember(pass: Pass) {
  try {
    sessionStorage.setItem(storage, JSON.stringify(pass));
  } catch {
    /* The tab can still take photos. */
  }
}

export function forget() {
  try {
    sessionStorage.removeItem(storage);
  } catch {
    /* Private tab. */
  }
  if (location.hash) history.replaceState(null, "", "/");
}

// Bind every encrypted value to its purpose, seat and (for stills) shot ID.
export async function seal(key: CryptoKey, data: ArrayBuffer, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const extra = new TextEncoder().encode(context);
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: extra }, key, data);
  const out = new Uint8Array(12 + body.byteLength);
  out.set(iv);
  out.set(new Uint8Array(body), 12);
  return base64(out);
}

export async function open(key: CryptoKey, data: string, context: string) {
  const raw = bytes(data);
  return crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: raw.subarray(0, 12),
      additionalData: new TextEncoder().encode(context),
    },
    key,
    raw.subarray(12),
  );
}
