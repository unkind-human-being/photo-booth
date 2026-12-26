import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const url = new URL("/api/booth", process.env.BOOTH_URL || "http://127.0.0.1:3000");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "Run against a local booth only.");
const settings = { size: "2x2", color: "blush", caption: "Us", timer: 3, stickers: true };
const id = (n = 32) => randomBytes(n).toString("base64url");
const blob = () => randomBytes(128).toString("base64");
const publicKey = () => createECDH("prime256v1").generateKeys("base64", "uncompressed");

async function request(body, status = 200) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = await res.json();
  assert.equal(res.status, status, body.action + " → " + res.status + " " + (reply.error || ""));
  assert.match(res.headers.get("cache-control"), /no-store/);
  if (status === 200) assert.ok(Number.isSafeInteger(reply.now));
  else assert.equal(typeof reply.error, "string");
  return reply;
}

function makeRoom() {
  const room = id(16),
    invite = id();
  const host = { room, role: "host", token: id() };
  const guest = { room, role: "guest", token: id() };
  const create = { room, action: "create", invite, token: host.token, publicKey: publicKey(), settings };
  const join = { room, action: "join", invite, token: guest.token, publicKey: publicKey() };
  return { host, guest, create, join };
}

const sync = (seat, extras = {}) => ({ ...seat, action: "sync", camera: true, ready: true, ...extras });

test("room admission is atomic, private, idempotent and revocable", async () => {
  const { create, join, host, guest } = makeRoom();
  await request({ ...create, room: { invalid: true } }, 400);
  await request({ ...create, settings: { ...settings, size: "toString" } }, 400);
  await request({ ...create, publicKey: undefined }, 400);
  const invalid = Buffer.alloc(65);
  invalid[0] = 4;
  await request({ ...create, publicKey: invalid.toString("base64") }, 400);
  await request(create);
  await request(create, 409);
  assert.equal((await request(sync(host))).state.peerKey, undefined);
  assert.match((await request({ ...join, invite: id() }, 410)).error, /code/i);
  await request({ ...join, publicKey: "invalid" }, 400);
  assert.equal((await request(sync({ ...guest, token: host.token }))).closed, true);
  const contenders = [guest, { ...guest, token: id() }];
  const attempts = await Promise.all(
    contenders.map(({ token }) =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...join, token }),
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const winner = contenders[attempts.findIndex((r) => r.ok)];
  await request({ ...join, token: winner.token });
  const claimed = await request({ ...join, token: winner.token, publicKey: publicKey() }, 409);
  assert.match(claimed.error, /code/i);
  const { state, now } = await request(sync(host));
  assert.equal(state.joined, true);
  assert.equal(state.peerKey, join.publicKey);
  assert.equal((await request(sync(winner))).state.peerKey, create.publicKey);
  assert.ok(Math.abs(state.expiresAt - now - 7_200_000) < 30_000);
  for (const key of [host.token, winner.token, join.invite, create.publicKey, "Hash"]) {
    assert.equal(JSON.stringify(state).includes(key), false);
  }
  await request({ ...winner, action: "end" });
  assert.equal((await request(sync(host))).closed, true);
});

test("preview exchange, timed capture, concurrent uploads, retake and all print sizes", async () => {
  const { create, join, host, guest } = makeRoom();
  const start = { ...host, action: "start", settings };
  await request(create);
  await request(join);
  await request(sync(host));
  await request(sync(guest, { ready: false }));
  await request(start, 409);
  await request(sync(guest, { settings }), 400);
  const piece = { art: "bunny", x: 120, y: 750, width: 200, turn: -24 };
  for (const decor of [
    { ...piece },
    [{ ...piece, art: "constructor" }],
    [{ ...piece, x: -1 }],
    [{ ...piece, y: 2000 }],
    [{ ...piece, width: 1001 }],
    [{ ...piece, turn: 181 }],
    Array(21).fill(piece),
  ]) {
    await request(sync(host, { settings: { ...settings, decor } }), 400);
  }
  for (const decor of [[piece], []]) {
    await request(sync(host, { settings: { ...settings, decor } }));
    assert.deepEqual((await request(sync(guest))).state.settings.decor, decor);
  }
  await request(sync(guest, { signalSince: -1 }), 400);
  await request({ ...start, ...guest }, 400);
  await request({ ...guest, action: "reset" }, 400);
  const preview = blob(),
    signal = blob();
  await request(sync(guest, { preview, signal }));
  const { state } = await request(sync(host));
  assert.equal(state.preview, preview);
  assert.equal(state.signal, signal);
  assert.ok(state.signalAt > 0 && state.previewAt > 0);
  assert.ok(state.peerCamera && state.peerOnline && state.guestReady);
  const cursors = { since: state.previewAt, signalSince: state.signalAt };
  const current = (await request(sync(host, cursors))).state;
  assert.ok(!current.preview && !current.previewAt && !current.signal && !current.signalAt);
  const nextSignal = blob();
  await request(sync(guest, { signal: nextSignal }));
  const renewed = (await request(sync(host, cursors))).state;
  assert.equal(renewed.signal, nextSignal);
  assert.ok(renewed.signalAt > state.signalAt && !renewed.preview);
  await request(sync(guest, { camera: false }));
  const paused = (await request(sync(host))).state;
  assert.ok(!paused.peerCamera && !paused.guestReady && !paused.preview && !paused.signal);
  await request(sync(guest));
  const resumed = (await request(sync(host))).state;
  assert.ok(!resumed.preview && !resumed.signal);
  await request(sync(guest, { preview, signal }));

  const { shots, now } = await request(start);
  assert.equal(shots.length, 1);
  const [{ id: shot, at }] = shots;
  assert.ok(at - now <= 5000 && at - now > 3000);
  await request(start, 409);
  const edited = { ...settings, size: "2x6", timer: 10, color: "mint", caption: "$hostHash" };
  const afterEdit = (await request(sync(host, { settings: edited }))).state;
  assert.deepEqual(afterEdit.settings, { ...settings, color: "mint", caption: "$hostHash" });
  await request({ ...start, retake: 0 }, 409);
  const upload = { ...host, action: "upload", shot, data: blob() };
  const other = { ...upload, ...guest, data: blob() };
  const photo = { ...host, action: "photo", shot, side: "guest" };
  await request(photo, 404);
  await request(upload, 409);
  await request({ ...upload, data: "a".repeat(1_500_004) }, 413);
  await request({ ...upload, data: "a".repeat(1_520_000) }, 413);
  await wait(at - Date.now());
  const stale = (await request(sync(host))).state;
  assert.equal(stale.preview, undefined);
  assert.equal(stale.signal, signal);

  await Promise.all([request(upload), request(other)]);
  await request({ ...upload, data: blob() });
  const final = (await request(sync(guest))).state;
  assert.ok(final.shots[0].host && final.shots[0].guest);
  assert.ok(!JSON.stringify(final).includes(other.data));
  assert.equal((await request(photo)).data, other.data);
  assert.equal((await request({ ...photo, ...guest, side: "host" })).data, upload.data);
  const retake = await request({ ...start, retake: 0 });
  assert.notEqual(retake.shots[0].id, shot);
  assert.equal(retake.shots[0].host, false);
  await request(photo, 404);
  await request(other, 404);

  for (const [size, count] of [
    ["2x6", 4],
    ["4x6", 3],
  ]) {
    await request({ ...host, action: "reset" });
    assert.equal((await request(sync(host))).state.guestReady, false);
    await request(sync(guest));
    const group = await request({ ...start, settings: { ...settings, size } });
    assert.equal(group.shots.length, count);
    for (let i = 1; i < count; i++) {
      assert.equal(group.shots[i].at - group.shots[i - 1].at, 4000);
    }
  }
  await request({ ...host, action: "end" });
  assert.equal((await request(sync(guest))).closed, true);
});
