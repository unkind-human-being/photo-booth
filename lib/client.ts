import type { Command, Reply, Seat } from "./protocol";

export type Pass = Seat & { invite: string; key: string };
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
export function randomId(length = 32) {
  return base64(crypto.getRandomValues(new Uint8Array(length)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function inviteLink(pass: Pass) {
  return location.origin + "/#join=" + [pass.room, pass.invite, pass.key].join(".");
}

// Room secrets travel in the URL fragment only. Never spread a Pass into a request.
export function credentials(pass: Pass): Seat {
  const { room, role, token } = pass;
  return { room, role, token };
}

export function fromLocation(): { pass: Pass; pending: boolean } | undefined {
  const join = location.hash.match(/^#join=([\w-]{22})\.([\w-]{43})\.([\w-]{43})$/);
  const room = join?.[1] ?? location.hash.match(/^#room=([\w-]{22})$/)?.[1];
  if (!room) return;
  try {
    const saved = sessionStorage.getItem("milina:" + room);
    if (saved) return { pass: JSON.parse(saved), pending: false };
  } catch {
    /* Private tabs may not provide storage. */
  }
  if (join)
    return {
      pass: { role: "guest", room, invite: join[2], key: join[3], token: randomId() },
      pending: true,
    };
}

export function remember(pass: Pass) {
  try {
    sessionStorage.setItem("milina:" + pass.room, JSON.stringify(pass));
    history.replaceState(null, "", "/#room=" + pass.room);
  } catch {
    /* The current tab can still take photos. */
  }
}

export function forget(room?: string) {
  if (room) {
    try {
      sessionStorage.removeItem("milina:" + room);
    } catch {
      /* Private tab. */
    }
  }
  history.replaceState(null, "", "/");
}

export function importKey(value: string) {
  return crypto.subtle.importKey(
    "raw",
    bytes(value.replaceAll("-", "+").replaceAll("_", "/")),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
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
