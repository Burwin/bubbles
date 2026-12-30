import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import request from "supertest";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";

const root = resolve(__dirname, "..");
const publicDir = resolve(root, "apps/web/public");
const doc = () =>
  new JSDOM(readFileSync(resolve(root, "apps/web/index.html"), "utf8")).window.document;

function asset(href: string | null | undefined): Buffer {
  expect(href, "install asset link").toBeTruthy();
  expect(href!.startsWith("/") && !href!.startsWith("//")).toBe(true);
  const file = join(publicDir, href!);
  expect(existsSync(file), `missing public asset ${href}`).toBe(true);
  return readFileSync(file);
}

function png(href: string | null | undefined) {
  const data = asset(href);
  expect(data.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), colorType: data[25] };
}

type Icon = { src: string; sizes: string; type: string; purpose?: string };
function manifest() {
  const link = doc().querySelector('head link[rel="manifest"]');
  return JSON.parse(asset(link?.getAttribute("href")).toString("utf8"));
}
function meta(name: string) {
  return doc().querySelector(`head meta[name="${name}"]`)?.getAttribute("content");
}

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]
  );
}

describe("BUB-6: the owner can install bubbles as an app on their phone", () => {
  it("BUB-6: the app links a standalone manifest named bubbles with theme and background colors", () => {
    const m = manifest();
    expect(m.name).toBe("bubbles");
    expect(m.short_name).toBe("bubbles");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.theme_color).toBe("#1b5ba3");
    expect(meta("theme-color")).toBe(m.theme_color);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("BUB-6: Android can use regular and maskable home-screen icons", () => {
    const icons: Icon[] = manifest().icons;
    expect(icons).toBeDefined();
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      const p = png(icon.src);
      expect(`${p.width}x${p.height}`).toBe(icon.sizes);
    }
    const purposes = (icon: Icon) => (icon.purpose ?? "any").split(/\s+/);
    for (const size of [192, 512]) {
      expect(icons.some((i) => i.sizes === `${size}x${size}` && purposes(i).includes("any"))).toBe(true);
    }
    expect(icons.some((i) => i.sizes === "512x512" && purposes(i).includes("maskable"))).toBe(true);
  });

  it("BUB-6: iPhone can add bubbles to the home screen and open it as an app", () => {
    const icon = doc().querySelector('head link[rel="apple-touch-icon"]');
    const p = png(icon?.getAttribute("href"));
    expect([p.width, p.height]).toEqual([180, 180]);
    // iOS expects an opaque home-screen icon.
    expect([0, 2]).toContain(p.colorType);
    expect(meta("apple-mobile-web-app-capable")).toBe("yes");
    expect(meta("mobile-web-app-capable")).toBe("yes");
    expect(meta("apple-mobile-web-app-title")).toBe("bubbles");
    expect(meta("apple-mobile-web-app-status-bar-style")).toBe("default");
    expect(meta("viewport")).toContain("viewport-fit=cover");
  });

  it("BUB-6: iPhone launch images match the device sizes they are declared for", () => {
    const links = [...doc().querySelectorAll('head link[rel="apple-touch-startup-image"]')];
    expect(links.length).toBeGreaterThan(0);
    const declared: string[] = [];
    for (const link of links) {
      const media = link.getAttribute("media") ?? "";
      const w = Number(media.match(/\(device-width:\s*(\d+)px\)/)?.[1]);
      const h = Number(media.match(/\(device-height:\s*(\d+)px\)/)?.[1]);
      const ratio = Number(media.match(/\(-webkit-device-pixel-ratio:\s*(\d+)\)/)?.[1]);
      expect(media).toContain("(orientation: portrait)");
      const p = png(link.getAttribute("href"));
      expect([p.width, p.height]).toEqual([w * ratio, h * ratio]);
      declared.push(`${p.width}x${p.height}`);
    }
    expect(declared).toEqual(expect.arrayContaining(["750x1334", "1170x2532", "1179x2556", "1320x2868"]));
  });

  it("BUB-6: opening the installed app again keeps the owner signed in and shows saved chores", async () => {
    const owner = "owner@example.com";
    const store = new MemoryChoreStore();
    const options = {
      ownerEmail: owner,
      sessionSecret: "home-screen-test-secret",
      store,
      verifier: {
        async verifyIdToken() {
          return { email: owner, email_verified: true };
        },
      },
    };
    const login = await request(createApp(options))
      .post("/api/auth/google")
      .send({ idToken: "owner" });
    expect(login.status).toBe(200);
    const setCookie = String(login.headers["set-cookie"]);
    const maxAge = Number(setCookie.match(/Max-Age=(\d+)/i)?.[1]);
    expect(maxAge).toBeGreaterThan(0);
    expect(setCookie).toContain("Path=/");

    const start = new URL(manifest().start_url, "https://bubbles.example.com");
    expect(start.pathname).toBe("/");
    const reopened = createApp(options);
    const cookie = setCookie.split(";")[0];
    const me = await request(reopened).get("/api/auth/me").set("Cookie", cookie);
    expect(me.body.authenticated).toBe(true);
    const chores = await request(reopened).get("/api/chores").set("Cookie", cookie);
    expect(chores.status).toBe(200);
    expect(chores.body.chores).toEqual(await store.list());
    expect((await request(reopened).get("/api/chores")).status).toBe(401);
  });

  it("BUB-6: the installed app does not cache chores or sign-in responses on the device", () => {
    manifest(); // Requires the installable app to exist.
    const web = [
      resolve(root, "apps/web/index.html"),
      ...files(publicDir),
      ...files(resolve(root, "apps/web/src")),
    ].filter((f) => /\.(html|js|ts|vue|webmanifest|css)$/.test(f));
    for (const f of web) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/\bcaches\s*\.\s*(open|put|add|addAll|match)\b|\bcache\s*\.\s*(put|add|addAll)\b/);
    }
  });
});
