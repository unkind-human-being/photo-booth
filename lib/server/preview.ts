import type { WebSocket, WebSocketData } from "@vercel/functions";
import type { Role } from "../protocol";
import { digest } from "./http";
import { getStore, type Room } from "./store";

export const FRAME_LIMIT = 50_000;
const VERIFY_MS = 5_000;
const IDLE_MS = 15_000;

type Link = { send: (message: string) => void; stop: () => void };
type Pair = Partial<Record<Role, Link>>;

// Only live connections on this instance can meet. There is no frame history,
// and the normal HTTP preview remains available across different instances.
const pairs = new Map<string, Pair>();

function available(room: Room | null): room is Room & { guestHash: string } {
  const now = Date.now();
  return (
    !!room?.guestHash &&
    room.hostCamera &&
    room.guestCamera &&
    now - Math.min(room.hostSeen, room.guestSeen) < 12_000 &&
    room.boothExpiresAt.getTime() > now
  );
}

async function authenticate(text: string) {
  const { room, role, token } = JSON.parse(text);
  if (
    typeof room !== "string" ||
    !/^[A-Za-z0-9_-]{22}$/.test(room) ||
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    (role !== "host" && role !== "guest")
  )
    return null;

  const store = await getStore();
  const found = await store.find({ _id: room, [role + "Hash"]: digest(token) });
  if (!available(found)) return null;
  const { _id, hostHash, guestHash, boothExpiresAt } = found;
  const expires = boothExpiresAt.getTime();
  // Bind both seats and the original expiry even if a deleted room ID is reused.
  const key = [_id, hostHash, guestHash, expires].join(":");
  async function verify() {
    const current = await store.find({ _id, hostHash, guestHash });
    return available(current) && current.boothExpiresAt.getTime() === expires;
  }
  return { key, role: role as Role, expires, verify };
}

export function acceptPreview(ws: WebSocket): void {
  let closed = false;
  let disconnect: (() => void) | undefined;
  const loginTimeout = setTimeout(stop, VERIFY_MS);

  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(loginTimeout);
    disconnect?.();
    if (ws.readyState === ws.OPEN) ws.close();
  }

  function send(message: string) {
    if (closed || ws.readyState !== ws.OPEN) return;
    if (message !== "paired" && message !== "waiting" && ws.bufferedAmount >= FRAME_LIMIT) return;
    try {
      ws.send(message, (error) => {
        if (error) stop();
      });
    } catch {
      stop();
    }
  }

  async function login(data: WebSocketData, binary: boolean) {
    if (binary || !Buffer.isBuffer(data) || data.length > 256) return stop();
    const auth = await authenticate(data.toString());
    if (!auth || closed || ws.readyState !== ws.OPEN) return stop();
    clearTimeout(loginTimeout);

    const { key, role, expires, verify } = auth;
    const opposite = role === "host" ? "guest" : "host";
    const pair: Pair = pairs.get(key) ?? {};
    const link: Link = { send, stop };
    const previous = pair[role];
    pairs.set(key, pair);
    pair[role] = link;
    previous?.stop();

    let lastFrame = Date.now();
    let checking = false;
    const deadline = setTimeout(stop, expires - Date.now());
    const heartbeat = setInterval(() => {
      if (checking || Date.now() - lastFrame >= IDLE_MS) return stop();
      checking = true;
      verify()
        .then((ok) => {
          checking = false;
          if (!ok && !closed) {
            stop();
            pair[opposite]?.stop();
          }
        })
        .catch(stop);
    }, VERIFY_MS);

    disconnect = () => {
      clearInterval(heartbeat);
      clearTimeout(deadline);
      if (pair[role] !== link) return;
      delete pair[role];
      if (pair[opposite]) pair[opposite].send("waiting");
      else pairs.delete(key);
    };

    // A tiny token bucket allows normal network jitter but never queues frames.
    let budget = 2;
    let tick = performance.now();
    ws.on("message", (data: WebSocketData, binary: boolean) => {
      if (
        closed ||
        Date.now() >= expires ||
        binary ||
        !Buffer.isBuffer(data) ||
        data.length > FRAME_LIMIT ||
        data.length % 4 !== 0
      )
        return stop();
      const now = performance.now();
      budget = Math.min(2, budget + ((now - tick) * 16) / 1000);
      tick = now;
      if (budget < 1) return;
      budget--;
      const frame = data.toString();
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(frame)) return stop();
      lastFrame = Date.now();
      pair[opposite]?.send(frame);
    });

    if (pair[opposite]) {
      pair[opposite].send("paired");
      send("paired");
    }
  }

  ws.on("error", stop);
  ws.once("close", stop);
  ws.once("message", (data, binary) => {
    void login(data, binary).catch(stop);
  });
}
