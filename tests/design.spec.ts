import { buffer } from "node:stream/consumers";
import { expect, test, type Page } from "@playwright/test";

const origin = process.env.BOOTH_URL ?? "http://127.0.0.1:3000";
test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

async function save(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download").click()]);
  return buffer(await file.createReadStream());
}

// The simulated camera only supplies green pixels. Detect pink headwear in
// the upper portion of each crop, well inside the frame, with stickers off.
async function hasPink(page: Page, isPrint: boolean, right = false) {
  return page.evaluate(
    async ({ isPrint, right }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 160;
      const c = canvas.getContext("2d")!;
      if (isPrint) {
        const print = document.querySelector<HTMLCanvasElement>(".paper canvas");
        if (!print) return false;
        c.drawImage(print, right ? 308 : 34, 34, 258, 230, 0, 0, 160, 160);
      } else {
        const source = document.querySelector<HTMLElement>(".relay")?.style.backgroundImage;
        if (!source) return false;
        const image = new Image();
        image.src = source.slice(5, -2);
        try {
          await image.decode();
        } catch {
          return false;
        }
        c.drawImage(image, 0, 0, 160, 160);
      }
      const d = c.getImageData(0, 0, 160, 160).data;
      let pink = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 165 && d[i] > d[i + 1] + 45 && d[i + 2] > 70) pink++;
      return pink > 100;
    },
    { isPrint, right },
  );
}

test("manual accessories reach snapshots and stills, and custom stickers sync across both prints", async ({
  browser,
}) => {
  test.setTimeout(130000);
  const host = await browser.newPage({ acceptDownloads: true });
  const guest = await browser.newPage({ viewport: { width: 375, height: 812 }, acceptDownloads: true });
  const pair = [host, guest];
  try {
    for (const page of pair) {
      page.setDefaultTimeout(30000);
      await page.addInitScript(() => {
        Object.defineProperty(window, "RTCPeerConnection", { value: undefined });
        Object.defineProperty(window, "Worker", { value: undefined });
      });
      await page.goto(origin);
    }
    await host.getByTestId("size-2x2").click();
    await host.getByRole("switch", { name: "Stickers" }).click();
    await host.getByTestId("invite").click();
    const code = await host.getByTestId("invite-code").inputValue();
    await guest.getByTestId("join-code").click();
    await guest.getByTestId("code-input").fill(code);
    await guest.getByTestId("join").click();
    await expect(guest.getByTestId("edit-stickers")).toHaveCount(0);
    await guest.getByTestId("camera-on").click();
    await host.getByTestId("camera-on").click();
    for (const page of pair) {
      await page.getByTestId(page === host ? "look-bunny" : "look-berry").click();
      await expect(page.getByTestId("filter-status")).toHaveAttribute("data-tracking", "unavailable", {
        timeout: 15000,
      });
      await page.getByTestId("adjust-look").click();
      await page.getByTestId("manual-look").click();
      await page.getByTestId("look-zoom").fill("104");
      await page.getByTestId("look-tilt").fill("-8");
      await page.getByTestId("my-accessory").press("ArrowLeft");
    }
    for (const page of pair) await expect.poll(() => hasPink(page, false), { timeout: 16000 }).toBe(true);
    await guest.getByTestId("ready").click();
    await host.getByTestId("shutter").click();
    for (const page of pair) {
      await expect(page.getByTestId("download")).toBeEnabled({ timeout: 35000 });
      for (const right of [true, false]) await expect.poll(() => hasPink(page, true, right)).toBe(true);
    }
    const first = await save(host);
    expect((await save(guest)).equals(first)).toBe(true);
    await host.getByTestId("edit-stickers").click();
    await host.getByTestId("clear-stickers").click();
    await host.getByTestId("sticker-butterfly").click();
    await host.getByTestId("sticker-size").fill("260");
    await host.getByTestId("sticker-rotation").fill("36");
    const sticker = host.getByTestId("placed-0");
    const old = await sticker.getAttribute("style");
    await sticker.press("Shift+ArrowRight");
    await expect(sticker).not.toHaveAttribute("style", old!);
    await host.getByRole("button", { name: "Undo" }).click();
    await expect(sticker).toHaveAttribute("style", old!);
    await host.getByRole("button", { name: "Redo" }).click();
    await host.getByTestId("apply-stickers").click();
    await expect(guest.getByRole("switch", { name: "Stickers" })).toHaveAttribute("aria-checked", "true", {
      timeout: 16000,
    });
    const edited = await save(host);
    expect(edited.equals(first)).toBe(false);
    expect(edited.equals(await save(guest))).toBe(true);
    await host.getByTestId("end").click();
    await host.getByTestId("confirm-end").click();
    await expect(host.getByTestId("invite")).toBeVisible({ timeout: 15000 });
  } finally {
    await Promise.all(pair.map((page) => page.close()));
  }
});
