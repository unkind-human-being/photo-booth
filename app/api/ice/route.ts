import type { Seat } from "../../../lib/protocol";
import { BoothError, check, digest, rateLimit, readJson } from "../../../lib/server/http";
import { turnServers } from "../../../lib/server/ice";
import { getStore } from "../../../lib/server/store";

export const runtime = "nodejs";

function reply(iceServers: RTCIceServer[], status = 200) {
  return Response.json(
    { iceServers },
    {
      status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    },
  );
}

function parseSeat(value: unknown): Seat {
  check(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 3);
  const { room, role, token } = value as Record<string, unknown>;
  check(typeof room === "string" && /^[A-Za-z0-9_-]{22}$/.test(room));
  check(role === "host" || role === "guest");
  check(typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token));
  return { room, role, token };
}

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    rateLimit("ice-ip:" + digest(ip), 30);
    const { room: _id, role, token } = parseSeat(await readJson(request, 1024));
    const store = await getStore();
    const hash = digest(token);
    const room = await store.find(role === "host" ? { _id, hostHash: hash } : { _id, guestHash: hash });
    if (!room) return reply([], 403);
    if (!room.guestHash) return reply([]);
    rateLimit("ice-room:" + _id, 10);
    return reply(await turnServers(room.boothExpiresAt));
  } catch (error) {
    return reply([], error instanceof BoothError ? error.status : 503);
  }
}
