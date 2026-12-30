import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import request from "supertest";
import { build } from "vite";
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

  it("BUB-6: the installed app does not cache chores or sign-in responses on the device", async () => {
    manifest(); // Requires the installable app to exist.
    const outDir = mkdtempSync(join(tmpdir(), "bubbles-home-screen-"));
    try {
      // CI runs tests before the build, so build a fresh copy here.
      await build({
        root: resolve(root, "apps/web"),
        configFile: resolve(root, "apps/web/vite.config.ts"),
        logLevel: "silent",
        build: { outDir, emptyOutDir: true, sourcemap: false },
      });
      const built = files(outDir);
      expect(built).toContain(join(outDir, "index.html"));
      expect(built.some((f) => f.endsWith(".js"))).toBe(true);

      const source = [
        resolve(root, "apps/web/index.html"),
        resolve(root, "apps/web/vite.config.ts"),
        resolve(root, "apps/web/package.json"),
        resolve(root, "package.json"),
        ...files(publicDir),
        ...files(resolve(root, "apps/web/src")),
        ...files(resolve(root, "packages")).filter((f) => {
          const parts = f.slice(resolve(root, "packages").length + 1).split("/");
          return !parts.some((p) => p === "node_modules" || p === "dist") && !f.endsWith(".test.ts");
        }),
      ];

      for (const f of [...source, ...built]) {
        if (!/\.(html|js|mjs|cjs|jsx|ts|tsx|mts|cts|vue|webmanifest|css|json|svg)$/.test(f)) continue;
        const text = readFileSync(f, "utf8");
        expect(text, f).not.toMatch(/\bcaches\s*\.\s*(open|put|add|addAll|match)\b|\bcache\s*\.\s*(put|add|addAll)\b/);
        // Reject any access to service workers, including aliased or bracket access,
        // and helpers such as vite-plugin-pwa that register them indirectly.
        expect(text, f).not.toMatch(/serviceWorker|service_worker|registerSW|virtual:pwa|workbox|vite-plugin-pwa/i);
        expect(text, f).not.toMatch(/\bcaches\b/);
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 30000);

  it("BUB-6: chore and authentication responses tell the browser not to store them", async () => {
    const owner = "owner@example.com";
    const store = new MemoryChoreStore([]);
    const app = createApp({
      ownerEmail: owner,
      sessionSecret: "home-screen-cache-test-secret",
      store,
      allowDevAuth: true,
      verifier: {
        async verifyIdToken(idToken: string) {
          if (idToken === "owner") return { email: owner, email_verified: true };
          if (idToken === "other") return { email: "other@example.com", email_verified: true };
          return null;
        },
      },
    });

    const check = async (
      label: string,
      pending: PromiseLike<{ status: number; headers: Record<string, any> }>,
      status: number
    ) => {
      const res = await pending;
      expect(res.status, label).toBe(status);
      expect(res.headers["cache-control"], label).toBe("no-store");
      return res;
    };

    await check("signed-out session", request(app).get("/api/auth/me"), 200);
    await check("missing token", request(app).post("/api/auth/google").send({}), 400);
    await check("invalid token", request(app).post("/api/auth/google").send({ idToken: "bad" }), 401);
    await check("other account", request(app).post("/api/auth/google").send({ idToken: "other" }), 403);
    await check(
      "malformed sign-in JSON",
      request(app).post("/api/auth/google").set("Content-Type", "application/json").send("{"),
      400
    );
    const login = await check(
      "sign-in",
      request(app).post("/api/auth/google").send({ idToken: "owner" }),
      200
    );
    const cookie = String(login.headers["set-cookie"]).split(";")[0];
    if (process.env.NODE_ENV !== "production") {
      await check("development sign-in", request(app).post("/api/auth/dev"), 200);
    }
    const disabledDev = createApp({ ownerEmail: owner, allowDevAuth: false, store });
    await check("disabled development sign-in", request(disabledDev).post("/api/auth/dev"), 404);

    await check("signed-in session", request(app).get("/api/auth/me").set("Cookie", cookie), 200);
    await check("signed-out chores", request(app).get("/api/chores"), 401);

    const chore = {
      title: "Change the furnace filter",
      repeat: { every: 3, unit: "months" },
      firstDueDate: "2027-01-01",
    };
    await check("save chore", request(app).put("/api/chores/filter").set("Cookie", cookie).send(chore), 200);
    await check("invalid chore", request(app).put("/api/chores/filter").set("Cookie", cookie).send({}), 400);
    await check(
      "malformed chore JSON",
      request(app).put("/api/chores/filter").set("Cookie", cookie).set("Content-Type", "application/json").send("{"),
      400
    );
    const first = await check("read chores", request(app).get("/api/chores").set("Cookie", cookie), 200);
    const conditional = request(app).get("/api/chores").set("Cookie", cookie);
    if (first.headers["etag"]) conditional.set("If-None-Match", first.headers["etag"]);
    const second = await conditional;
    expect([200, 304]).toContain(second.status);
    expect(second.headers["cache-control"]).toBe("no-store");
    await check("delete chore", request(app).delete("/api/chores/filter").set("Cookie", cookie), 204);
    await check("sign out", request(app).post("/api/auth/logout").set("Cookie", cookie), 200);

    const broken = new MemoryChoreStore([]);
    broken.list = async () => {
      throw new Error("storage unavailable");
    };
    const failing = createApp({ ownerEmail: owner, sessionSecret: "home-screen-cache-test-secret", store: broken });
    await check("storage failure", request(failing).get("/api/chores").set("Cookie", cookie), 500);
  });
});
