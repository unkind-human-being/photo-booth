import { expect, test, type Page } from "@playwright/test";

const baseURL = process.env.BOOTH_URL ?? "http://127.0.0.1:3000";
type TestWindow = Window & { boothTestPeer?: RTCPeerConnection };

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: [
      "--allow-loopback-in-peer-connection",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

async function sample(page: Page) {
  return page.evaluate(async () => {
    const peer = (window as TestWindow).boothTestPeer;
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Partner camera"]');
    if (peer?.connectionState !== "connected" || !video?.videoWidth || video.paused) return null;
    if (!(video.srcObject instanceof MediaStream)) return null;
    const track = video.srcObject.getVideoTracks()[0];
    const receiver = peer.getReceivers().find((item) => item.track === track);
    if (!receiver || track.readyState !== "live" || track.muted) return null;

    const stats = await receiver.getStats();
    const inbound = Array.from(stats.values()).find(
      (item) => item.type === "inbound-rtp" && item.kind === "video",
    ) as RTCInboundRtpStreamStats | undefined;
    if (!inbound?.framesDecoded || !inbound.bytesReceived) return null;
    return {
      id: track.id,
      time: video.currentTime,
      frames: inbound.framesDecoded,
      bytes: inbound.bytesReceived,
    };
  });
}

async function expectMovingVideo(page: Page) {
  let first: Awaited<ReturnType<typeof sample>> = null;
  await expect
    .poll(
      async () => {
        const now = await sample(page);
        if (!now) return false;
        if (!first || first.id !== now.id) first = now;
        return now.frames >= first.frames + 3 && now.bytes > first.bytes && now.time > first.time;
      },
      { timeout: 45_000, message: "Partner video should receive, decode and play fresh WebRTC frames" },
    )
    .toBe(true);
}

test("an eight-digit code connects two live cameras and supports reconnecting", async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await browser.newPage({ permissions: ["camera"] });
  const guest = await browser.newPage({ permissions: ["camera"] });
  const pair = [host, guest];
  try {
    for (const page of pair) {
      page.setDefaultTimeout(45_000);
      await page.addInitScript(() => {
        // Keep a reference to the app's native peer. All tracks and signaling pass through unchanged.
        const addTrack = RTCPeerConnection.prototype.addTrack;
        RTCPeerConnection.prototype.addTrack = function (
          this: RTCPeerConnection,
          ...args: Parameters<typeof addTrack>
        ) {
          (window as TestWindow).boothTestPeer = this;
          return addTrack.apply(this, args);
        };
      });
    }

    await host.goto(baseURL);
    await host.getByTestId("invite").click();
    const field = host.getByTestId("invite-code");
    await expect(field).toHaveValue(/^\d{4} ?\d{4}$/, { timeout: 45_000 });
    const code = (await field.inputValue()).replace(" ", "");
    await guest.goto(baseURL);
    await guest.getByTestId("join-code").click();
    await guest.getByTestId("code-input").fill(code);
    await guest.getByTestId("join").click();
    await guest.getByTestId("camera-on").click();
    await host.getByTestId("camera-on").click();
    await Promise.all(pair.map(expectMovingVideo));

    await guest.getByRole("button", { name: "Turn off camera" }).click();
    await host.waitForFunction(
      () => !document.querySelector<HTMLVideoElement>('video[aria-label="Partner camera"]')?.srcObject,
    );
    await guest.getByTestId("camera-on").click();
    await Promise.all(pair.map(expectMovingVideo));
    await host.getByTestId("end").click();
    await host.getByTestId("confirm-end").click();
    await expect(host.getByTestId("invite")).toBeVisible({ timeout: 45_000 });
  } finally {
    await Promise.all(pair.map((page) => page.close()));
  }
});
