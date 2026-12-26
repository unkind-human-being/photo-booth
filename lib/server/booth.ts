import { randomBytes } from "node:crypto";
import { COUNTS, type Command, type Reply, type Role, type RoomState, type Shot } from "../protocol";
import { BoothError, digest } from "./http";
import { getStore, type Room } from "./store";

const LIFETIME = 2 * 60 * 60 * 1000;
const ONLINE_WINDOW = 12_000;
type Result = Omit<Reply, "now">;
type Sync = Extract<Command, { action: "sync" }>;
type Start = Extract<Command, { action: "start" }>;

const missingRoom = () => new BoothError(410, "This room has ended or expired. Please start a new booth.");
const photoId = (shot: string, role: Role) => "photo:" + shot + ":" + role;
const files = (shots: Shot[]) => shots.flatMap(({ id }) => [photoId(id, "host"), photoId(id, "guest")]);

function heartbeat(command: Sync, now: number): Partial<Room> {
  const { role, camera, ready, preview, signal, settings } = command;
  const patch: Partial<Room> = { [role + "Seen"]: now, [role + "Camera"]: camera };
  if (role === "guest") patch.guestReady = camera && ready;
  if (settings) patch.settings = settings;
  if (!camera || preview) {
    patch[`${role}Preview`] = camera ? preview : "";
    patch[`${role}PreviewAt`] = camera ? now : 0;
  }
  if (!camera || signal) {
    patch[`${role}Signal`] = camera ? signal : "";
    patch[`${role}SignalAt`] = camera ? now : 0;
  }
  return patch;
}

// Only send the partner's latest encrypted preview and signal. Credentials,
// invite hashes, and full-resolution pictures never belong in this response.
function publicState(room: Room, command: Sync, now: number): RoomState {
  const peer = command.role === "host" ? "guest" : "host";
  const peerOnline = now - room[`${peer}Seen`] < ONLINE_WINDOW;
  const peerCamera = peerOnline && room[`${peer}Camera`];
  const previewAt = room[`${peer}PreviewAt`] ?? 0;
  const signalAt = room[`${peer}SignalAt`] ?? 0;
  const newer = peerCamera && previewAt > (command.since ?? 0) && now - previewAt <= 4_000;
  const newSignal = peerCamera && signalAt > (command.signalSince ?? 0);
  return {
    settings: { ...room.settings, ...room.locked },
    expiresAt: room.boothExpiresAt.getTime(),
    joined: !!room.guestHash,
    peerKey: room[`${peer}Key`] ?? undefined,
    peerOnline,
    peerCamera,
    guestReady: room.guestReady && now - room.guestSeen < ONLINE_WINDOW,
    preview: newer ? room[`${peer}Preview`] : undefined,
    previewAt: newer ? previewAt : undefined,
    signal: newSignal ? room[`${peer}Signal`] : undefined,
    signalAt: newSignal ? signalAt : undefined,
    shots: room.shots,
  };
}

function schedule(room: Room, { settings, retake }: Start, now: number) {
  if (
    !room.guestHash ||
    !room.guestReady ||
    !room.hostCamera ||
    !room.guestCamera ||
    now - Math.min(room.hostSeen, room.guestSeen) >= ONLINE_WINDOW
  ) {
    throw new BoothError(409, "Both cameras must be on and your partner must be ready.");
  }
  const { size, timer } = settings;
  const makeShot = (n: number): Shot => ({
    id: randomBytes(16).toString("base64url"),
    at: now + (timer + 2 + n * (timer + 1)) * 1000,
    host: false,
    guest: false,
  });
  if (retake !== undefined) {
    if (!room.shots[retake] || room.locked?.size !== size || room.locked?.timer !== timer)
      throw new BoothError(409, "Choose a photo from the current set to retake.");
    if (room.shots.some((shot) => shot.at > now))
      throw new BoothError(409, "Wait for the countdown to finish before retaking a photo.");
    return room.shots.map((shot, i) => (i === retake ? makeShot(0) : shot));
  }
  if (room.shots.length) throw new BoothError(409, "A photo set is already in progress.");
  return Array.from({ length: COUNTS[size] }, (_, n) => makeShot(n));
}

export async function run(command: Command): Promise<Result> {
  const store = await getStore();
  const now = Date.now();
  const { room: _id, token, action } = command;
  const hash = digest(token);

  if (action === "create") {
    await store.create({
      _id,
      boothExpiresAt: new Date(now + LIFETIME),
      hostHash: hash,
      guestHash: null,
      hostKey: command.publicKey,
      guestKey: null,
      inviteHash: digest(command.invite),
      hostSeen: now,
      guestSeen: 0,
      hostCamera: false,
      guestCamera: false,
      guestReady: false,
      settings: command.settings,
      locked: null,
      shots: [],
      revision: 0,
    });
    return {};
  }
  if (action === "join") {
    const code = { _id, inviteHash: digest(command.invite) };
    const claimed = await store.find(
      { ...code, guestHash: null },
      { guestHash: hash, guestKey: command.publicKey, guestSeen: now },
    );
    if (!claimed) {
      const existing = await store.find(code);
      if (!existing)
        throw new BoothError(410, "This code is invalid or expired. Check the digits or ask for a new code.");
      if (existing.guestHash !== hash || existing.guestKey !== command.publicKey)
        throw new BoothError(409, "This code has already been used. Ask your partner for a new code.");
    }
    return {};
  }

  const seat = command.role === "host" ? { _id, hostHash: hash } : { _id, guestHash: hash };
  if (action === "sync") {
    const room = await store.find(seat, heartbeat(command, now), command);
    if (!room) return { closed: true };
    return { state: publicState(room, command, Date.now()) };
  }
  if (action === "end") {
    const room = await store.remove(seat);
    if (!room) throw missingRoom();
    await store.discard(files(room.shots));
    return {};
  }

  // A heartbeat never writes the shot list. For operations that do, a revision
  // check prevents simultaneous uploads from losing the other person's flag.
  let saved = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    const room = await store.find(seat);
    if (!room) throw missingRoom();
    const match = { ...seat, revision: room.revision };
    const revision = room.revision + 1;
    if (action === "start") {
      const shots = schedule(room, command, Date.now());
      if (shots.some((shot) => shot.at + 10_000 >= room.boothExpiresAt.getTime()))
        throw new BoothError(409, "This room is about to expire. Please make a new booth.");
      const { size, timer } = command.settings;
      const changed = await store.find(
        { ...match, hostCamera: true, guestCamera: true, guestReady: true },
        { shots, revision, settings: command.settings, locked: { size, timer } },
      );
      if (!changed) continue;
      if (command.retake !== undefined) await store.discard(files([room.shots[command.retake]]));
      return { shots };
    }
    if (action === "reset") {
      if (!(await store.find(match, { revision, shots: [], locked: null, guestReady: false }))) continue;
      await store.discard(files(room.shots));
      return {};
    }

    const shot = room.shots.find((item) => item.id === command.shot);
    if (!shot) throw new BoothError(404, "This photo is no longer in your set.");
    if (action === "photo") {
      const data = shot[command.side] && (await store.readPhoto(photoId(shot.id, command.side)));
      if (!data) throw new BoothError(404, "This photo has not arrived yet.");
      return { data };
    }

    if (shot[command.role]) return {};
    if (shot.at > Date.now() + 1000) throw new BoothError(409, "The countdown is still running.");
    const id = photoId(shot.id, command.role);
    if (!saved) {
      await store.savePhoto({ _id: id, boothExpiresAt: room.boothExpiresAt, data: command.data });
      saved = true;
    }
    const shots = room.shots.map((item) => (item === shot ? { ...item, [command.role]: true } : item));
    if (await store.find(match, { revision, shots })) return {};
    // A reset or end may have raced this upload. Discard the obsolete file.
    const current = await store.find(seat);
    if (!current?.shots.some((item) => item.id === shot.id)) {
      await store.discard([id]);
      throw new BoothError(409, "The photo set has changed.");
    }
  }
  throw new BoothError(409, "The booth is busy. Please try again.");
}
