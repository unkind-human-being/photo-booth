import { buffer } from "node:stream/consumers";
import { expect, test, type Page } from "@playwright/test";

const baseURL = process.env.BOOTH_URL ?? "http://127.0.0.1:3000";

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

async function downloadSquare(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download").click()]);
  const png = await buffer(await download.createReadStream());
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([600, 600]);
  return png;
}

async function matchingPrints(host: Page, guest: Page) {
  const [a, b] = await Promise.all([downloadSquare(host), downloadSquare(guest)]);
  expect(a.equals(b), "Both partners should receive the same PNG").toBe(true);
  return a;
}

test("two partners can capture, retake and save a square without WebRTC", async ({ browser }) => {
  test.setTimeout(180_000);
  // browser.newPage creates a fresh, independent context for each participant.
  const host = await browser.newPage({ acceptDownloads: true });
  const guest = await browser.newPage({ acceptDownloads: true });
  try {
    for (const page of [host, guest]) {
      page.setDefaultTimeout(45_000);
      await page.addInitScript(() => {
        Object.defineProperty(window, "RTCPeerConnection", { value: undefined });
      });
    }

    await host.goto(baseURL);
    await host.getByTestId("size-2x2").click();
    await host.getByTestId("invite").click();
    const code = host.getByTestId("invite-code");
    await expect(code).toHaveValue(/^\d{4} ?\d{4}$/, { timeout: 45000 });
    expect(new URL(host.url()).hash).toBe("");
    // Check the clipboard payload without modifying the developer's real clipboard.
    await host.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text: string) => (document.body.dataset.copied = text) },
      });
    });
    await host.getByRole("button", { name: "Copy code" }).click();
    await expect(host.locator("body")).toHaveAttribute("data-copied", (await code.inputValue()).replace(" ", ""));
    await guest.goto(baseURL);
    await guest.getByTestId("join-code").click();
    await guest.getByTestId("code-input").fill("https://example.com/12345678");
    await expect(guest.getByTestId("join")).toBeDisabled();
    await guest.getByTestId("code-input").fill("0123 4567");
    await expect(guest.getByTestId("code-input")).toHaveValue("01234567");
    await guest.getByTestId("code-input").fill(await code.inputValue());
    await guest.getByTestId("join").click();
    await guest.getByTestId("camera-on").click();
    await host.getByTestId("camera-on").click();
    expect(new URL(guest.url()).hash).toBe("");
    await expect(host.locator(".relay")).toBeVisible({ timeout: 15000 });
    await expect(guest.locator(".relay")).toBeVisible({ timeout: 15000 });
    await guest.getByTestId("ready").click();
    await host.getByTestId("shutter").click();
    const first = await matchingPrints(host, guest);

    await host.getByTestId("retake-0").click();
    // Wait for both copies of the old print to become unavailable.
    await Promise.all(
      [host, guest].map((page) =>
        expect(
          page.getByTestId("download").and(page.locator(':not(:disabled, [aria-disabled="true"])')),
        ).toBeHidden({ timeout: 15_000 }),
      ),
    );
    const second = await matchingPrints(host, guest);
    expect(second.equals(first), "The moving test camera should produce a new shot").toBe(false);

    await host.getByTestId("reset").click();
    await host.getByTestId("confirm-reset").click();
    await host.getByTestId("shutter").waitFor();
    await host.getByTestId("end").click();
    await host.getByTestId("confirm-end").click();
    await expect(host.getByTestId("invite")).toBeVisible({ timeout: 45_000 });
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});
