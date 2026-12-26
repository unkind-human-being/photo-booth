import { COLORS, COUNTS, type Command, type Settings } from "../protocol";
import { BoothError, check } from "./http";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function encrypted(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

function settings(value: unknown): Settings {
  check(record(value));
  const { size, color, timer, caption, stickers } = value;
  check(typeof size === "string" && Object.hasOwn(COUNTS, size));
  check(typeof color === "string" && Object.hasOwn(COLORS, color));
  check(timer === 3 || timer === 5 || timer === 10);
  check(typeof caption === "string" && Array.from(caption).length <= 30);
  check(typeof stickers === "boolean");
  return { size: size as Settings["size"], color: color as Settings["color"], timer, caption, stickers };
}

// Construct a fresh typed command. Never spread untrusted objects into queries.
export function parseCommand(body: unknown): Command {
  check(record(body));
  const { room, token: secret, invite, role, action, shot } = body;
  check(typeof room === "string" && /^[A-Za-z0-9_-]{22}$/.test(room) && token(secret));
  if (action === "create" || action === "join") {
    check(token(invite) && invite !== secret);
    const auth = { room, token: secret, invite };
    return action === "create" ? { ...auth, action, settings: settings(body.settings) } : { ...auth, action };
  }
  check(role === "host" || role === "guest");
  const seat = { room, token: secret, role } as const;
  switch (action) {
    case "sync": {
      const { camera, ready, preview, since, signal } = body;
      check(typeof camera === "boolean" && typeof ready === "boolean");
      check(preview === undefined || encrypted(preview, 50_000));
      check(signal === undefined || encrypted(signal, 100_000));
      check(since === undefined || (typeof since === "number" && Number.isSafeInteger(since) && since >= 0));
      const requested = body.settings === undefined ? undefined : settings(body.settings);
      check(role === "host" || !requested);
      return { ...seat, action, camera, ready, preview, since, signal, settings: requested };
    }
    case "reset":
    case "start": {
      check(role === "host", "Only the host can control the shutter.");
      if (action === "reset") return { ...seat, action };
      const { retake } = body;
      check(
        retake === undefined ||
          (typeof retake === "number" && Number.isInteger(retake) && retake >= 0 && retake < 4),
      );
      return { ...seat, action, settings: settings(body.settings), retake };
    }
    case "end":
      return { ...seat, action };
    case "upload":
    case "photo": {
      check(typeof shot === "string" && /^[A-Za-z0-9_-]{22}$/.test(shot));
      if (action === "upload") {
        if (typeof body.data === "string" && body.data.length > 1_500_000) {
          throw new BoothError(413, "This photo is too large. Please retake it.");
        }
        check(encrypted(body.data, 1_500_000));
        return { ...seat, action, shot, data: body.data };
      }
      check(body.side === "host" || body.side === "guest");
      return { ...seat, action, shot, side: body.side };
    }
    default:
      throw new BoothError(400, "Unknown booth action.");
  }
}
