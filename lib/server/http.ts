import { createHash } from "node:crypto";

// Dev hot reloads can create multiple copies of this class in a cached store.
// Only errors constructed here are safe to pass through to a browser.
const BOOTH_ERROR = Symbol.for("milina.server.booth-error");
export class BoothError extends Error {
  readonly [BOOTH_ERROR] = true;
  static [Symbol.hasInstance](value: unknown): value is BoothError {
    return value instanceof Error && BOOTH_ERROR in value;
  }

  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function check(valid: unknown, message = "Invalid booth request."): asserts valid {
  if (!valid) throw new BoothError(400, message);
}

// Also enforce the cap on chunked requests that arrive without Content-Length.
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new BoothError(415, "Send JSON to the booth.");
  const source = request.headers.get("sec-fetch-site");
  if (source && source !== "same-origin" && source !== "none")
    throw new BoothError(403, "Open the booth directly to continue.");

  const tooLarge = new BoothError(413, "This photo is too large. Please retake it.");
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge;
  const reader = request.body?.getReader();
  check(reader);
  const decoder = new TextDecoder();
  let count = 0,
    text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    count += value.byteLength;
    if (count > maxBytes) {
      await reader.cancel();
      throw tooLarge;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new BoothError(400, "Unreadable booth request.");
  }
}

// A bounded per-instance traffic guard. For a public deployment, set a second
// limit at the platform edge so that it applies across all server instances.
const traffic = new Map<string, { start: number; used: number }>();
export function rateLimit(key: string, perMinute: number) {
  const now = Date.now();
  let window = traffic.get(key);
  if (!window || now - window.start >= 60_000) {
    if (traffic.size >= 4096) traffic.delete(traffic.keys().next().value!);
    window = { start: now, used: 0 };
    traffic.set(key, window);
  }
  if (++window.used > perMinute) throw new BoothError(429, "Too many requests. Try again in a minute.");
}
