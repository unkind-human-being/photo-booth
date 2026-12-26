import { createHmac, randomBytes } from "node:crypto";
import { isIPv6 } from "node:net";

// Only accept TURN URIs. In particular, a list must not contain STUN entries,
// embedded credentials, HTTP URLs, or arbitrary query parameters.
function turnUrl(value: unknown, cloudflare = false): value is string {
  if (typeof value !== "string" || value.length > 320) return false;
  const parts =
    /^(turns?):(\[[a-fA-F0-9:.]+\]|[a-zA-Z0-9.-]+)(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(value);
  if (!parts) return false;
  const [, scheme, host, port, transport] = parts;
  if (scheme === "turns" && transport === "udp") return false;
  if (port && (+port < 1 || +port > 65535)) return false;
  if (cloudflare) return host === "turn.cloudflare.com";
  if (host.startsWith("[")) return isIPv6(host.slice(1, -1));
  return (
    host.length <= 253 &&
    host.split(".").every((label) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label))
  );
}

async function cloudflareServers(id: string, token: string, seconds: number): Promise<RTCIceServer[]> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return [];
  // The bearer token is the TURN key secret. Never forward client headers,
  // the room identifier, or a seat credential to the relay provider.
  const res = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: Math.max(60, seconds) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    },
  );
  if (!res.ok) return [];
  const data: unknown = await res.json();
  if (!data || typeof data !== "object" || !("iceServers" in data) || !Array.isArray(data.iceServers))
    return [];
  const result: RTCIceServer[] = [];
  for (const entry of data.iceServers) {
    if (!entry || typeof entry !== "object") continue;
    const { username, credential } = entry;
    if (typeof username !== "string" || !username || typeof credential !== "string" || !credential) continue;
    if (username.includes(token) || credential.includes(token)) continue;
    const list: unknown[] = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    const urls = list.filter((url) => turnUrl(url, true));
    if (urls.length) result.push({ urls, username, credential });
  }
  return result;
}

export async function turnServers(
  expiresAt: Date,
  env: NodeJS.ProcessEnv = process.env,
): Promise<RTCIceServer[]> {
  const seconds = Math.ceil((expiresAt.getTime() - Date.now()) / 1000);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 7200) return [];

  const id = env.CLOUDFLARE_TURN_KEY_ID?.trim();
  const token = env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (id && token) {
    try {
      const managed = await cloudflareServers(id, token, seconds);
      if (managed.length) return managed;
    } catch {
      // TURN is optional. Avoid logging a provider error containing secrets.
    }
  }

  const secret = env.TURN_SHARED_SECRET;
  const urls = (env.TURN_URLS ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter((url) => turnUrl(url));
  if (!secret?.trim() || !urls.length) return [];

  // coturn's use-auth-secret mode signs "Unix expiry:opaque user ID".
  const username = Math.ceil(expiresAt.getTime() / 1000) + ":" + randomBytes(16).toString("base64url");
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return [{ urls, username, credential }];
}
