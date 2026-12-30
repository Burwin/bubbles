// @vitest-environment jsdom
// H-351 with H-354: completing a chore preserves notes, and holding applies only on the main view.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createApp, MemoryChoreStore } from "../../api/src/app";
import App from "./App.vue";
import type { HomeMaintenanceChore } from "../../../packages/adapter-home-maintenance/src/index";

const chore: HomeMaintenanceChore = {
  id: "furnace",
  title: "Check furnace filter",
  repeat: { every: 3, unit: "months" },
  firstDueDate: "2026-12-15",
  lastDoneDate: "2026-09-15",
  importance: 2,
  notes: "Original notes",
};
const PRIMARY = { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 };
let store: MemoryChoreStore;
let app: ReturnType<typeof createApp>;
let cookie: string[];
let wrapper: VueWrapper | undefined;
let holdWrites = false;
let failWrites = false;
let pending: (() => void) | null = null;

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await flushPromises();
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  vi.stubGlobal("scrollTo", vi.fn());
  holdWrites = false;
  failWrites = false;
  pending = null;
  store = new MemoryChoreStore([chore]);
  app = createApp({
    ownerEmail: "owner@example.com",
    sessionSecret: "test-secret",
    store,
    verifier: {
      verifyIdToken: async (token: string) => ({
        email: token === "other" ? "other@example.com" : "owner@example.com",
        email_verified: true,
      }),
    },
  });
  const login = await request(app).post("/api/auth/google").send({ idToken: "owner" });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toLowerCase() as "get" | "put" | "patch" | "post" | "delete";
    const completion = (method === "put" || method === "patch") && !url.endsWith("/notes");
    if (completion && holdWrites) await new Promise<void>((resolve) => { pending = resolve; });
    if (completion && failWrites) return new Response(JSON.stringify({ error: "failed" }), { status: 500 });
    const req = request(app)[method](url).set("Cookie", cookie);
    if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
    const res = await req;
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), { status: res.status });
  }));
});

afterEach(() => {
  pending?.();
  pending = null;
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function openApp() {
  wrapper = mount(App, { attachTo: document.body });
  await settle();
  return wrapper;
}
const item = (w: VueWrapper) => w.findAll('[data-testid="bubble"], [data-testid="list-item"]').find((e) => e.attributes("data-id") === "furnace")!;
const stored = async () => (await store.list()).find((c) => c.id === "furnace")!;
const clickText = async (w: VueWrapper, text: string) => {
  const b = w.findAll("button").find((x) => x.text().includes(text));
  expect(b, text).toBeTruthy();
  await b!.trigger("click");
  await settle();
};
async function complete(w: VueWrapper) {
  await item(w).trigger("pointerdown", PRIMARY);
  await new Promise((r) => setTimeout(r, 1100));
  await settle();
}
async function editNotes(w: VueWrapper, notes: string) {
  await item(w).trigger("click", { detail: 0 });
  await settle();
  expect(w.find('[data-testid="chore-details"]').exists()).toBe(true);
  await clickText(w, "Edit notes");
  await w.get("textarea").setValue(notes);
  await clickText(w, "Save changes");
}

describe("H-351 — completion and notes together", () => {
  it("BUB-3, BUB-4, BUB-51: only the owner can save a completion, and it changes only the last-done date", async () => {
    const url = "/api/chores/furnace/done";
    expect((await request(app).patch(url).send({ lastDoneDate: "2026-12-30" })).status).toBe(401);
    expect((await request(app).patch(url).set("Authorization", "Bearer other").send({ lastDoneDate: "2026-12-30" })).status).toBe(403);
    for (const body of [{}, { lastDoneDate: "nope" }, { lastDoneDate: "2026-02-30" }, { lastDoneDate: null }]) {
      expect((await request(app).patch(url).set("Cookie", cookie).send(body)).status).toBe(400);
    }
    expect((await request(app).patch("/api/chores/missing/done").set("Cookie", cookie).send({ lastDoneDate: "2026-12-30" })).status).toBe(404);
    expect(await stored()).toEqual(chore);
    const res = await request(app).patch(url).set("Cookie", cookie).send({ lastDoneDate: "2026-12-30", notes: "ignored" });
    expect(res.status).toBe(200);
    expect(await stored()).toEqual({ ...chore, lastDoneDate: "2026-12-30" });
  });

  it("BUB-24, BUB-51: notes saved while a completion is being saved are kept", async () => {
    holdWrites = true;
    const w = await openApp();
    await complete(w);
    expect(pending).not.toBeNull();
    await editNotes(w, "New notes");
    expect((await stored()).notes).toBe("New notes");
    const release = pending!;
    pending = null;
    release();
    await settle();
    expect(await stored()).toEqual({ ...chore, notes: "New notes", lastDoneDate: "2026-12-30" });
    expect(w.get('[data-testid="chore-details"]').text()).toContain("New notes");
  });

  it("BUB-24, BUB-51: a failed completion puts back the old date and keeps notes saved meanwhile", async () => {
    holdWrites = true;
    failWrites = true;
    const w = await openApp();
    await complete(w);
    await editNotes(w, "New notes");
    const release = pending!;
    pending = null;
    release();
    await settle();
    expect(await stored()).toEqual({ ...chore, notes: "New notes" });
    expect(w.get('[data-testid="chore-details"]').text()).toContain("New notes");
    await clickText(w, "All bubbles");
    expect(w.find('[data-testid="bubble"][data-id="furnace"]').exists()).toBe(true);
    await item(w).trigger("click", { detail: 0 });
    await settle();
    expect(w.get('[data-testid="chore-details"]').text()).toContain("New notes");
  });

  it("BUB-67, BUB-68: holding inside details or the notes editor does not mark the chore done", async () => {
    const w = await openApp();
    await item(w).trigger("click", { detail: 0 });
    await settle();

    async function hold(selector: string) {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
      vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
      const target = w.get(selector);
      await target.trigger("pointerdown", PRIMARY);
      await vi.advanceTimersByTimeAsync(1500);
      expect(w.find('[data-testid="hold-ring"]').exists()).toBe(false);
      expect(w.find('[data-testid="hold-hint"]').exists()).toBe(false);
      await target.trigger("pointerup", PRIMARY);
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
      await settle();
    }

    await hold('[data-testid="edit-notes"]');
    await clickText(w, "Edit notes");
    await w.get("textarea").setValue("Draft notes");
    await hold("textarea");
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe("Draft notes");
    expect(await stored()).toEqual(chore);
    await clickText(w, "Cancel");
    await clickText(w, "All bubbles");
    expect(w.find('[data-testid="main-screen"]').exists()).toBe(true);
    await complete(w);
    expect(await stored()).toEqual({ ...chore, lastDoneDate: "2026-12-30" });
  });

  it("BUB-73: releasing a hold over another control does not activate that control, but a new click does", async () => {
    const w = await openApp();
    const add = w.get('[data-testid="add-chore-button"]').element as HTMLButtonElement;
    await item(w).trigger("pointerdown", PRIMARY);
    await new Promise((r) => setTimeout(r, 1100));
    window.dispatchEvent(Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 10, clientY: 10 }), { pointerId: 1 }));
    await settle();
    add.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await settle();
    expect(w.find('[data-testid="add-chore-form"]').exists()).toBe(false);

    add.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { bubbles: true, button: 0 }), { pointerId: 1, isPrimary: true }));
    add.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await settle();
    expect(w.find('[data-testid="add-chore-form"]').exists()).toBe(true);
  });

  it("BUB-73: after a cancelled hold, a new click on another control still works", async () => {
    const w = await openApp();
    const el = item(w);
    await el.trigger("pointerdown", PRIMARY);
    await el.trigger("pointercancel", PRIMARY);
    await settle();
    const add = w.get('[data-testid="add-chore-button"]').element as HTMLButtonElement;
    add.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { bubbles: true, button: 0 }), { pointerId: 1, isPrimary: true }));
    add.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await settle();
    expect(w.find('[data-testid="add-chore-form"]').exists()).toBe(true);
  });

  it("BUB-2: a completion that finishes after signing out does not bring the chore back", async () => {
    holdWrites = true;
    const w = await openApp();
    await complete(w);
    await clickText(w, "Sign out");
    expect(w.find('[data-testid="signin-screen"]').exists()).toBe(true);
    const release = pending!;
    pending = null;
    release();
    await settle();
    const state = (w.vm as any).$.setupState;
    expect(state.chores).toEqual([]);
  });
});
