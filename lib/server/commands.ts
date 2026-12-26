import { ECDH } from "node:crypto";
import { COLORS, COUNTS, type Command, type Settings } from "../protocol";
import { MAX_STICKERS, MAX_WIDTH, MIN_WIDTH, STICKERS, type Placement, type StickerKind } from "../stickers";
import { BoothError, check } from "./http";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function validPublicKey(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 88) return false;
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 65 || bytes[0] !== 4) return false;
  try {
    // OpenSSL checks that this is a valid P-256 point. A round trip also
    // requires the canonical standard-base64 encoding used for admission.
    return ECDH.convertKey(bytes, "prime256v1", undefined, "base64", "uncompressed") === value;
  } catch {
    return false;
  }
}

function cursor(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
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

function integer(value: unknown, min: number, max: number): number {
  check(typeof value === "number" && Number.isInteger(value) && value >= min && value <= max);
  return value;
}

function placements(value: unknown): Placement[] {
  check(Array.isArray(value) && value.length <= MAX_STICKERS);
  return value.map((item: unknown) => {
    check(record(item));
    check(typeof item.art === "string" && Object.hasOwn(STICKERS, item.art));
    return {
      art: item.art as StickerKind,
      x: integer(item.x, 0, 1000),
      y: integer(item.y, 0, 1000),
      width: integer(item.width, MIN_WIDTH, MAX_WIDTH),
      turn: integer(item.turn, -180, 180),
    };
  });
}

function settings(value: unknown): Settings {
  check(record(value));
  const { size, color, timer, caption, stickers } = value;
  check(typeof size === "string" && Object.hasOwn(COUNTS, size));
  check(typeof color === "string" && Object.hasOwn(COLORS, color));
  check(timer === 3 || timer === 5 || timer === 10);
  check(typeof caption === "string" && Array.from(caption).length <= 30);
  check(typeof stickers === "boolean");
  const result: Settings = {
    size: size as Settings["size"],
    color: color as Settings["color"],
    timer,
    caption,
    stickers,
  };
  if (value.decor !== undefined) result.decor = placements(value.decor);
  return result;
}

// Construct a fresh typed command. Never spread untrusted objects into queries.
export function parseCommand(body: unknown): Command {
  check(record(body));
  const { room, token: secret, invite, role, action, shot } = body;
  check(typeof room === "string" && /^[A-Za-z0-9_-]{22}$/.test(room) && token(secret));
  if (action === "create" || action === "join") {
    check(token(invite) && invite !== secret);
    check(validPublicKey(body.publicKey), "Could not verify your device key. Refresh and try again.");
    const auth = { room, token: secret, invite, publicKey: body.publicKey };
    return action === "create" ? { ...auth, action, settings: settings(body.settings) } : { ...auth, action };
  }
  check(role === "host" || role === "guest");
  const seat = { room, token: secret, role } as const;
  switch (action) {
    case "sync": {
      const { camera, ready, preview, since, signal, signalSince } = body;
      check(typeof camera === "boolean" && typeof ready === "boolean");
      check(preview === undefined || encrypted(preview, 50_000));
      check(signal === undefined || encrypted(signal, 100_000));
      check(cursor(since) && cursor(signalSince));
      const requested = body.settings === undefined ? undefined : settings(body.settings);
      check(role === "host" || !requested);
      return { ...seat, action, camera, ready, preview, since, signal, signalSince, settings: requested };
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
