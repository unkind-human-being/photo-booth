import { upgradeWebSocket } from "@vercel/functions";
import { digest, rateLimit } from "../../../lib/server/http";
import { acceptPreview, FRAME_LIMIT } from "../../../lib/server/preview";

export const runtime = "nodejs";
export const maxDuration = 300;

function reject(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const { headers } = request;
  // Some proxies consume the hop-by-hop Upgrade header. The actual socket
  // handshake is still checked by the runtime before we receive a connection.
  const upgrade = headers.get("upgrade")?.toLowerCase() === "websocket" || headers.has("sec-websocket-key");
  if (request.method !== "GET" || !upgrade) return reject(426);

  // Credentials are sent in the first WebSocket message so they stay out of URLs.
  const url = new URL(request.url);
  if (url.search || headers.get("origin") !== url.origin) return reject(403);

  try {
    const ip = headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    rateLimit("preview:" + digest(ip), 60);
  } catch {
    return reject(429);
  }
  try {
    return await upgradeWebSocket(acceptPreview, { maxPayload: FRAME_LIMIT });
  } catch {
    // Ordinary Next.js servers have no Vercel upgrade context.
    return reject(503);
  }
}
