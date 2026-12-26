import { MongoClient, MongoServerError, type Collection } from "mongodb";
import type { Role, Settings, Shot } from "../protocol";
import { BoothError } from "./http";

// Small room state and large image payloads live in separate documents.
// Both expire at the same instant. Neither a heartbeat nor a retry extends it.
export type Room = {
  _id: string;
  boothExpiresAt: Date;
  hostHash: string;
  guestHash: string | null;
  hostKey: string;
  guestKey: string | null;
  inviteHash: string;
  hostSeen: number;
  guestSeen: number;
  hostCamera: boolean;
  guestCamera: boolean;
  guestReady: boolean;
  hostPreview?: string;
  guestPreview?: string;
  hostPreviewAt?: number;
  guestPreviewAt?: number;
  hostSignal?: string;
  guestSignal?: string;
  hostSignalAt?: number;
  guestSignalAt?: number;
  settings: Settings;
  locked: Pick<Settings, "size" | "timer"> | null;
  shots: Shot[];
  revision: number;
};
type Photo = { _id: string; boothExpiresAt: Date; data: string };
type Filter = Pick<Room, "_id"> &
  Partial<
    Pick<
      Room,
      "hostHash" | "guestHash" | "inviteHash" | "revision" | "hostCamera" | "guestCamera" | "guestReady"
    >
  >;

type Viewer = { role: Role; since?: number; signalSince?: number };
type Store = {
  create(room: Room): Promise<void>;
  find(filter: Filter, patch?: Partial<Room>, viewer?: Viewer): Promise<Room | null>;
  remove(filter: Filter): Promise<Room | null>;
  savePhoto(photo: Photo): Promise<void>;
  readPhoto(id: string): Promise<string | undefined>;
  discard(ids: string[]): Promise<void>;
};

function duplicate() {
  return new BoothError(409, "That code is in use. Please create a new code.");
}

// Advance a seat's clock atomically, even for concurrent updates within a
// millisecond. Only fields supplied by this heartbeat receive a new cursor.
function heartbeatUpdate(role: Role, patch: Partial<Room>) {
  const seen = `${role}Seen` as const;
  const next = { $max: [patch[seen], { $add: [`$${seen}`, 1] }] };
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    // Treat user content such as captions beginning with "$" as literal data.
    set[key] = { $literal: value };
  }
  set[seen] = next;
  if (patch[`${role}PreviewAt`]) set[`${role}PreviewAt`] = next;
  if (patch[`${role}SignalAt`]) set[`${role}SignalAt`] = next;
  return [{ $set: set }];
}

// Avoid repeatedly transferring a large SDP or preview from Atlas when the
// browser already received it. Metadata remains available on every heartbeat.
function heartbeatProjection({ role, since = 0, signalSince = 0 }: Viewer) {
  const peer = role === "host" ? "guest" : "host";
  const newer = (field: string, cursor: number) => ({
    $cond: [{ $gt: [`$${field}At`, cursor] }, `$${field}`, "$$REMOVE"],
  });
  return {
    settings: 1,
    locked: 1,
    shots: 1,
    boothExpiresAt: 1,
    guestHash: 1,
    guestReady: 1,
    guestSeen: 1,
    hostSeen: 1,
    [`${peer}Key`]: 1,
    [`${peer}Camera`]: 1,
    [`${peer}PreviewAt`]: 1,
    [`${peer}SignalAt`]: 1,
    [`${peer}Preview`]: newer(`${peer}Preview`, Math.max(since, Date.now() - 4_001)),
    [`${peer}Signal`]: newer(`${peer}Signal`, signalSince),
  };
}

function database(rooms: Collection<Room>, photos: Collection<Photo>): Store {
  return {
    async create(room) {
      try {
        await rooms.insertOne(room);
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) throw duplicate();
        throw error;
      }
    },
    async find(filter, patch, viewer) {
      const match = { ...filter, boothExpiresAt: { $gt: new Date() } };
      if (patch && viewer) {
        return rooms.findOneAndUpdate(match, heartbeatUpdate(viewer.role, patch), {
          projection: heartbeatProjection(viewer),
          returnDocument: "after",
        });
      }
      const projection = { hostPreview: 0, hostSignal: 0, guestPreview: 0, guestSignal: 0 };
      // Compare and update atomically to arbitrate joins and simultaneous uploads.
      return patch
        ? rooms.findOneAndUpdate(match, { $set: patch }, { projection, returnDocument: "after" })
        : rooms.findOne(match, { projection });
    },
    async remove(filter) {
      return rooms.findOneAndDelete({ ...filter, boothExpiresAt: { $gt: new Date() } });
    },
    async savePhoto(photo) {
      // A retry cannot replace a photo already downloaded by the other participant.
      const { _id, ...contents } = photo;
      await photos.updateOne({ _id }, { $setOnInsert: contents }, { upsert: true });
    },
    async readPhoto(_id) {
      return (await photos.findOne({ _id, boothExpiresAt: { $gt: new Date() } }))?.data;
    },
    async discard(ids) {
      if (ids.length) await photos.deleteMany({ _id: { $in: ids } });
    },
  };
}

// Vercel fields take a value. Tolerate a pasted .env line or its wrapping quotes.
function envValue(name: string) {
  let value = process.env[name]?.trim() ?? "";
  if (value.startsWith(name + "=")) value = value.slice(name.length + 1).trim();
  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.endsWith(quote)) value = value.slice(1, -1).trim();
  return value;
}

async function connect(uri: string) {
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri) || /[<>\r\n]/.test(uri)) {
    throw new BoothError(
      503,
      "DB_URI · Check the Production MONGODB_URI. Use the full connection string with no placeholders, then redeploy.",
    );
  }
  const client = new MongoClient(uri, {
    maxPoolSize: 8,
    maxIdleTimeMS: 45_000,
    serverSelectionTimeoutMS: 7_500,
  });
  try {
    await client.connect();
    const db = client.db(envValue("MONGODB_DATABASE") || "photobooth");
    const name = envValue("MONGODB_COLLECTION") || "milina";
    const rooms = db.collection<Room>(name);
    await rooms.createIndex({ boothExpiresAt: 1 }, { expireAfterSeconds: 0 });
    return database(rooms, db.collection<Photo>(name));
  } catch (error) {
    await client.close();
    throw error;
  }
}

// Development only. Each check-and-write is synchronous, just as each MongoDB
// findOneAndUpdate is atomic. Timers are unref'd so they never hold Node open.
function inMemory(): Store {
  const rooms = new Map<string, Room>();
  const photos = new Map<string, Photo>();
  function match(filter: Filter) {
    const room = rooms.get(filter._id);
    if (!room || room.boothExpiresAt.getTime() <= Date.now()) return null;
    return (Object.keys(filter) as (keyof Filter)[]).every((key) => room[key] === filter[key]) ? room : null;
  }
  function expire<T extends { _id: string; boothExpiresAt: Date }>(map: Map<string, T>, doc: T) {
    const { _id, boothExpiresAt } = doc;
    setTimeout(() => {
      if (map.get(_id)?.boothExpiresAt === boothExpiresAt) map.delete(_id);
    }, boothExpiresAt.getTime() - Date.now()).unref();
  }
  return {
    async create(room) {
      if (rooms.has(room._id)) throw duplicate();
      rooms.set(room._id, room);
      expire(rooms, room);
    },
    async find(filter, patch, viewer) {
      const current = match(filter);
      if (!current || !patch) return current;
      const updated = { ...current, ...patch };
      if (viewer) {
        const { role } = viewer;
        const seen = `${role}Seen` as const;
        const next = Math.max(updated[seen], current[seen] + 1);
        updated[seen] = next;
        if (patch[`${role}PreviewAt`]) updated[`${role}PreviewAt`] = next;
        if (patch[`${role}SignalAt`]) updated[`${role}SignalAt`] = next;
      }
      rooms.set(current._id, updated);
      return updated;
    },
    async remove(filter) {
      const current = match(filter);
      if (current) rooms.delete(current._id);
      return current;
    },
    async savePhoto(photo) {
      if (!photos.has(photo._id)) {
        photos.set(photo._id, photo);
        expire(photos, photo);
      }
    },
    async readPhoto(id) {
      const photo = photos.get(id);
      return photo && photo.boothExpiresAt.getTime() > Date.now() ? photo.data : undefined;
    },
    async discard(ids) {
      for (const id of ids) photos.delete(id);
    },
  };
}

// Reuse the pool across requests, including hot reloads in development.
const cache = globalThis as typeof globalThis & {
  milinaDatabase?: Promise<Store>;
  milinaMemory?: Store;
};

export async function getStore(): Promise<Store> {
  const uri = envValue("MONGODB_URI");
  if (uri) {
    return (cache.milinaDatabase ??= connect(uri).catch((error) => {
      delete cache.milinaDatabase;
      throw error;
    }));
  }
  if (!process.env.VERCEL && (process.env.NODE_ENV === "development" || process.env.BOOTH_MEMORY === "1")) {
    return (cache.milinaMemory ??= inMemory());
  }
  throw new BoothError(503, "DB_MISSING · Set MONGODB_URI for Production in Vercel and redeploy.");
}
