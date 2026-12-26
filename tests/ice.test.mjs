// node --experimental-strip-types --test tests/ice.test.mjs
// Set BOOTH_URL only for an additional test against a local development server.
import assert from "node:assert/strict";
import { createECDH, createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { turnServers } from "../lib/server/ice.ts";

const expires = () => new Date(Date.now() + 3_600_000);
const managed = {
  CLOUDFLARE_TURN_KEY_ID: "dummy-turn-key",
  CLOUDFLARE_TURN_API_TOKEN: "dummy-turn-secret",
};

test("no credentials for an unconfigured or expired room", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected request");
  });
  assert.deepEqual(await turnServers(expires(), {}), []);
  assert.deepEqual(await turnServers(new Date(0), managed), []);
  assert.deepEqual(await turnServers(expires(), { ...managed, CLOUDFLARE_TURN_KEY_ID: "../" }), []);
  assert.equal(network.mock.callCount(), 0);
});

test("only temporary TURN credentials survive a mocked Cloudflare response", async (t) => {
  const turn = "turns:turn.cloudflare.com:443?transport=tcp";
  const stun = "stun:stun.cloudflare.com:3478";
  const network = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      {
        iceServers: [
          { urls: [stun] },
          {
            urls: [stun, turn, "turn:unexpected.invalid:3478"],
            username: "temp",
            credential: "pass",
            extra: "private",
          },
          { urls: [turn], username: "echo", credential: managed.CLOUDFLARE_TURN_API_TOKEN },
        ],
      },
      { status: 201 },
    ),
  );
  assert.deepEqual(await turnServers(expires(), managed), [
    { urls: [turn], username: "temp", credential: "pass" },
  ]);
  const [endpoint, options] = network.mock.calls[0].arguments;
  assert.equal(
    endpoint,
    "https://rtc.live.cloudflare.com/v1/turn/keys/dummy-turn-key/credentials/generate-ice-servers",
  );
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, "Bearer dummy-turn-secret");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.ok(options.signal instanceof AbortSignal);
  const body = JSON.parse(options.body);
  assert.deepEqual(Object.keys(body), ["ttl"]);
  assert.ok(body.ttl <= 3600 && body.ttl >= 3598);
  await turnServers(new Date(Date.now() + 15_000), managed);
  assert.equal(JSON.parse(network.mock.calls[1].arguments[1].body).ttl, 60);
});

test("coturn credentials match the room expiry and use a distinct temporary user", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Simulated provider outage");
  });
  const expiry = expires();
  const local = {
    TURN_URLS:
      "turn:127.0.0.1:3478?transport=udp, turns:localhost:443?transport=tcp, stun:localhost, https://localhost",
    TURN_SHARED_SECRET: "offline-test-secret",
  };
  const [host] = await turnServers(expiry, local);
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(host.urls, ["turn:127.0.0.1:3478?transport=udp", "turns:localhost:443?transport=tcp"]);
  assert.equal(Number(host.username.split(":")[0]), Math.ceil(expiry.getTime() / 1000));
  const signed = createHmac("sha1", local.TURN_SHARED_SECRET).update(host.username).digest("base64");
  assert.equal(host.credential, signed);
  assert.equal(JSON.stringify(host).includes(local.TURN_SHARED_SECRET), false);
  const [guest] = await turnServers(expiry, { ...managed, ...local });
  assert.notEqual(guest.username, host.username);
  assert.deepEqual(await turnServers(expiry, managed), []);
});

const base = process.env.BOOTH_URL;
test("local /api/ice requires two claimed seats and a valid credential", { skip: !base }, async () => {
  const url = new URL(base);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "Use a local booth only.");
  const id = (n = 32) => randomBytes(n).toString("base64url");
  const publicKey = () => createECDH("prime256v1").generateKeys("base64", "uncompressed");
  const room = id(16),
    invite = id();
  const host = { room, token: id(), role: "host" };
  const guest = { room, token: id(), role: "guest" };
  async function send(path, body, status = 200) {
    const result = await fetch(new URL(path, url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
    });
    assert.equal(result.status, status);
    assert.match(result.headers.get("cache-control"), /no-store/);
    return result.json();
  }
  const settings = { size: "2x6", color: "blush", timer: 3, caption: "Us", stickers: true };
  await send("/api/booth", {
    action: "create",
    room,
    invite,
    token: host.token,
    publicKey: publicKey(),
    settings,
  });
  try {
    assert.deepEqual(await send("/api/ice", host), { iceServers: [] });
    await send("/api/ice", guest, 403);
    await send("/api/booth", { action: "join", room, invite, token: guest.token, publicKey: publicKey() });
    await send("/api/ice", { ...host, ttl: 7200 }, 400);
    await send("/api/ice", { ...host, role: "guest" }, 403);
    await send("/api/ice", { ...guest, token: invite }, 403);
    for (const seat of [host, guest]) {
      const result = await send("/api/ice", seat);
      assert.deepEqual(Object.keys(result), ["iceServers"]);
      assert.ok(Array.isArray(result.iceServers));
      for (const server of result.iceServers) {
        assert.ok(server.urls.length && server.urls.every((uri) => /^turns?:/.test(uri)));
        assert.ok(server.username && server.credential);
      }
    }
  } finally {
    await send("/api/booth", { ...host, action: "end" });
  }
  await send("/api/ice", guest, 403);
});
