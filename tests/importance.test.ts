// @vitest-environment jsdom
// H-356: Give some chores more or less importance.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";
import App from "../apps/web/src/App.vue";
import { BubbleView } from "../packages/view/src/index";
import type { HomeMaintenanceChore } from "../packages/adapter-home-maintenance/src/index";

const OWNER = "owner@example.com";
const original: HomeMaintenanceChore = {
  id: "furnace",
  title: "Check furnace filter",
  repeat: { every: 3, unit: "months" },
  firstDueDate: "2026-12-15",
  lastDoneDate: "2026-09-15",
  importance: 2,
  notes: "Repeats: every 3 months\n\nHow to:\n1. Turn off the furnace.\n2. Replace the filter.",
};
const other: HomeMaintenanceChore = {
  id: "empty",
  title: "Clean the gutters",
  repeat: { every: 6, unit: "months" },
  firstDueDate: "2027-04-01",
  lastDoneDate: null,
  notes: "",
};

let store: MemoryChoreStore;
let app: ReturnType<typeof createApp>;
let cookie: string[];
let wrapper: VueWrapper | undefined;
let failNextWrite = false;
let writes: { method: string; url: string }[] = [];

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await flushPromises();
  }
}

beforeEach(async () => {
  vi.stubGlobal("scrollTo", vi.fn());
  store = new MemoryChoreStore([original, other]);
  app = createApp({
    ownerEmail: OWNER,
    sessionSecret: "test-secret",
    store,
    verifier: {
      verifyIdToken: async (token: string) => ({
        email: token === "other" ? "other@example.com" : OWNER,
        email_verified: true,
      }),
    },
  });
  const login = await request(app).post("/api/auth/google").send({ idToken: "owner" });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
  failNextWrite = false;
  writes = [];
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toLowerCase() as "get" | "put" | "patch" | "post" | "delete";
    if (method !== "get") {
      writes.push({ method, url });
      if (failNextWrite) {
        failNextWrite = false;
        return new Response(JSON.stringify({ error: "failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
      }
    }
    const req = request(app)[method](url).set("Cookie", cookie);
    if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
    const res = await req;
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": "application/json" } });
  }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function openApp() {
  wrapper?.unmount();
  wrapper = mount(App, { attachTo: document.body });
  await settle();
  return wrapper;
}

async function openDetails(id = "furnace") {
  const w = await openApp();
  const target = w.findAll('[data-testid="bubble"], [data-testid="list-item"]').find((e) => e.attributes("data-id") === id);
  expect(target, "chore is on the main view").toBeTruthy();
  await target!.trigger("click", { detail: 0 });
  await settle();
  expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe(id);
  return w;
}

function button(w: VueWrapper, text: string) {
  return w.findAll("button").find((b) => b.text() === text);
}

async function click(w: VueWrapper, text: string) {
  const b = button(w, text);
  expect(b, "button " + text).toBeTruthy();
  await b!.trigger("click");
  await settle();
}


async function stored(id = "furnace") {
  return (await store.list()).find((c) => c.id === id);
}

function day(offset: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

async function openEditor(id = "furnace") {
  const w = await openDetails(id);
  await click(w, "Edit chore");
  expect(w.find('[data-testid="edit-chore-form"]').exists(), "edit chore form is open").toBe(true);
  return w;
}

const levels = [
  { rule: "BUB-85", label: "Low", importance: 0.5 },
  { rule: "BUB-86", label: "Normal", importance: 1 },
  { rule: "BUB-87", label: "High", importance: 2 },
] as const;

function group(w: VueWrapper) {
  return w.get('[role="radiogroup"][aria-label="Importance"]');
}
function selected(w: VueWrapper) {
  return group(w).findAll('[role="radio"][aria-checked="true"]').map((e) => e.text());
}
async function choose(w: VueWrapper, label: string) {
  const options = group(w).findAll('[role="radio"]');
  const option = options.find((e) => e.text() === label);
  expect(option, "importance choice " + label).toBeTruthy();
  await option!.trigger("click");
}
async function openAdd() {
  const w = await openApp();
  await w.get('[data-testid="add-chore-button"]').trigger("click");
  await settle();
  await w.get('[data-testid="chore-title"]').setValue("New chore");
  await w.get('[data-testid="repeat-every"]').setValue(10);
  await w.get('[data-testid="repeat-unit-days"]').trigger("click");
  await w.get('[data-testid="first-due"]').setValue(day(5));
  return w;
}
async function added() {
  return (await store.list()).find((c) => c.title === "New chore");
}
function weight(w: VueWrapper, id: string) {
  // BUB-105: chores below 50% are in the list; check the weight the main view received.
  const items = w.getComponent(BubbleView).props("items");
  const found = items.find((i) => i.id === id);
  expect(found).toBeTruthy();
  const shownAs = found!.weight >= 0.5 ? "bubble" : "list-item";
  expect(w.find('[data-testid="' + shownAs + '"][data-id="' + id + '"]').exists()).toBe(true);
  return found!.weight;
}
const newBody = {
  title: "New chore",
  repeat: { every: 10, unit: "days" },
  firstDueDate: "2027-01-10",
};
const editBody = { title: original.title, repeat: original.repeat };
const put = (body: object) => request(app).put("/api/chores/new").set("Cookie", cookie).send(body);
const patch = (body: object) => request(app).patch("/api/chores/furnace").set("Cookie", cookie).send(body);

describe("H-356 — choosing importance", () => {
  it("BUB-82, BUB-29: adding a chore offers only Low, Normal, and High importance", async () => {
    const w = await openAdd();
    const form = w.get('[data-testid="add-chore-form"]');
    expect(form.get('[role="radiogroup"][aria-label="Importance"]').findAll('[role="radio"]').map((e) => e.text()))
      .toEqual(["Low", "Normal", "High"]);
    for (const level of levels) {
      await choose(w, level.label);
      expect(selected(w)).toEqual([level.label]);
    }
    expect(writes).toEqual([]);
  });

  it("BUB-30, BUB-29: adding a chore preselects Normal, which is optional", async () => {
    let w = await openAdd();
    expect(selected(w)).toEqual(["Normal"]);
    expect(w.get('[data-testid="add-chore-form"]').text()).toContain("Importance");
    await click(w, "Add chore");
    const saved = (await added())!;
    expect(saved).toBeDefined();
    expect(saved.importance ?? 1).toBe(1);

    w = await openAdd();
    await choose(w, "High");
    await click(w, "Cancel");
    w = await openAdd();
    expect(selected(w)).toEqual(["Normal"]);
  });

  it("BUB-83, BUB-31, BUB-29: editing a chore offers only Low, Normal, and High importance", async () => {
    const w = await openEditor();
    const form = w.get('[data-testid="edit-chore-form"]');
    expect(form.get('[role="radiogroup"][aria-label="Importance"]').findAll('[role="radio"]').map((e) => e.text()))
      .toEqual(["Low", "Normal", "High"]);
    for (const level of levels) {
      await choose(w, level.label);
      expect(selected(w)).toEqual([level.label]);
    }
    expect(writes).toEqual([]);
  });

  it.each(levels)("BUB-84: editing starts with the chore's current importance, $label", async ({ label, importance }) => {
    await store.save({ ...original, importance });
    const w = await openEditor();
    expect(selected(w)).toEqual([label]);
  });

  it.each([
    { stored: 0.1, label: "Low" },
    { stored: 0.7, label: "Low" },
    { stored: 0.8, label: "Normal"},
    { stored: 1.4, label: "Normal"},
    { stored: 1.6, label: "High" },
    { stored: 3, label: "High" },
    { stored: undefined, label: "Normal"},
    { stored: null, label: "Normal"},
  ])("BUB-84, BUB-30: an existing importance of $stored shows as $label and stays unchanged until saved", async (c) => {
    const chore = { ...original } as any;
    if (c.stored === undefined) delete chore.importance;
    else chore.importance = c.stored;
    await store.save(chore);

    let w = await openEditor();
    expect(selected(w)).toEqual([c.label]);
    expect(await stored()).toEqual(chore);
    expect(writes).toEqual([]);
    await choose(w, c.label === "Low" ? "High" : "Low");
    await click(w, "Cancel");
    expect(await stored()).toEqual(chore);
    expect(writes).toEqual([]);

    w = await openEditor();
    expect(selected(w)).toEqual([c.label]);
  });

  it.each(levels)("$rule, BUB-29, BUB-101: adding a chore with $label saves $importance", async ({ label, importance }) => {
    const w = await openAdd();
    await choose(w, label);
    await click(w, "Add chore");
    const saved = (await added())!;
    expect(saved).toBeDefined();
    expect(saved.importance).toBe(importance);
    const details = await openDetails(saved.id);
    expect(details.get('[data-testid="chore-details"]').text()).not.toMatch(/importance/i);
    const editor = await openEditor(saved.id);
    expect(selected(editor)).toEqual([label]);
    await store.delete("furnace");
    await store.delete("empty");
    const main = await openApp();
    expect(weight(main, saved.id)).toBeCloseTo(2 ** -2.5 * importance, 6);
  });

  it.each(levels.flatMap((level) => ["furnace", "empty"].map((id) => ({ ...level, id }))))(
    "$rule, BUB-31, BUB-100, BUB-101: editing $id to $label saves $importance",
    async ({ label, importance, id }) => {
      await store.delete(id === "furnace" ? "empty" : "furnace");
      const start = importance === 2 ? 0.5 : 2;
      const chore: HomeMaintenanceChore = id === "furnace"
        ? { ...original, importance: start, lastDoneDate: day(-5), repeat: { every: 10, unit: "days" } }
        : { ...other, importance: start, firstDueDate: day(5), repeat: { every: 10, unit: "days" } };
      await store.save(chore);
      const w = await openEditor(id);
      await store.save({ ...chore, notes: "Newer notes" });
      await choose(w, label);
      await click(w, "Save changes");
      expect(await stored(id)).toEqual({ ...chore, notes: "Newer notes", importance });
      expect(w.get('[data-testid="chore-details"]').text()).not.toMatch(/importance/i);
      await w.get('[data-testid="details-back"]').trigger("click");
      await settle();
      expect(weight(w, id)).toBeCloseTo(2 ** -2.5 * importance, 6);
      const reopened = await openEditor(id);
      expect(selected(reopened)).toEqual([label]);
    }
  );

  it.each(["Cancel", "Escape"])("BUB-76, BUB-31: %s discards an unsaved change to importance", async (how) => {
    const w = await openEditor();
    await choose(w, "Low");
    if (how === "Cancel") await click(w, "Cancel");
    else {
      await w.get('[data-testid="edit-chore-form"]').trigger("keydown", { key: "Escape" });
      await settle();
    }
    expect(writes).toEqual([]);
    expect(await stored()).toEqual(original);
    await click(w, "Edit chore");
    expect(selected(w)).toEqual(["High"]);
  });

  it("BUB-31, BUB-84: a failed save keeps the chosen importance for another try", async () => {
    const w = await openEditor();
    failNextWrite = true;
    await choose(w, "Low");
    await click(w, "Save changes");
    expect(w.get('[role="alert"]').text()).toContain("could not be saved");
    expect(selected(w)).toEqual(["Low"]);
    expect(await stored()).toEqual(original);
    await click(w, "Save changes");
    expect((await stored())!.importance).toBe(0.5);
  });

  it("BUB-83, BUB-84: importance can be chosen with the keyboard", async () => {
    const w = await openEditor();
    const option = (label: string) => group(w).findAll('[role="radio"]').find((e) => e.text() === label)!;
    expect(group(w).findAll('[role="radio"]').map((e) => e.attributes("tabindex"))).toEqual(["-1", "-1", "0"]);
    await option("High").trigger("keydown", { key: "ArrowRight" });
    expect(selected(w)).toEqual(["Low"]);
    expect(document.activeElement).toBe(option("Low").element);
    expect(w.findAll('[role="radio"][aria-checked="true"]').map((e) => e.text())).toContain("Months");
  });
});

describe("H-356 — saving importance on the server", () => {
  it.each(levels)("$rule: the server saves $importance for new and existing chores", async ({ importance }) => {
    const created = await put({ ...newBody, importance });
    expect(created.status).toBe(200);
    expect((await stored("new"))!.importance).toBe(importance);
    const edited = await patch({ ...editBody, importance });
    expect(edited.status).toBe(200);
    expect(await stored()).toEqual({ ...original, importance });
  });

  it("BUB-29, BUB-30, BUB-31: the server allows a new chore without importance and keeps existing importance when an edit omits it", async () => {
    expect((await put(newBody)).status).toBe(200);
    expect((await stored("new"))!.importance).toBeUndefined();
    const legacy = { ...original, importance: 1.5 };
    await store.save(legacy);
    expect((await patch({ ...editBody, title: "Renamed" })).status).toBe(200);
    expect(await stored()).toEqual({ ...legacy, title: "Renamed" });
    const listed = await request(app).get("/api/chores").set("Cookie", cookie);
    expect(listed.body.chores.find((c: HomeMaintenanceChore) => c.id === "furnace")).toEqual({ ...legacy, title: "Renamed" });
  });

  it.each([0, -1, 0.25, 0.75, 1.5, 3, 99, "1", "High", null, true, [], [1], {}].map((v) => ({ v })))(
    "BUB-85, BUB-86, BUB-87: the server rejects and does not save importance $v",
    async ({ v }) => {
      expect((await put({ ...newBody, importance: v })).status).toBe(400);
      expect(await stored("new")).toBeUndefined();
      expect((await put(newBody)).status).toBe(200);
      expect((await put({ ...newBody, title: "Changed", importance: v })).status).toBe(400);
      expect((await stored("new"))!.title).toBe("New chore");
      expect((await patch({ ...editBody, title: "Changed", importance: v })).status).toBe(400);
      expect(await stored()).toEqual(original);
    }
  );

  it("BUB-3, BUB-29, BUB-31: only the owner can choose or edit a chore's importance", async () => {
    expect((await request(app).put("/api/chores/new").send({ ...newBody, importance: 2 })).status).toBe(401);
    expect((await request(app).patch("/api/chores/furnace").send({ ...editBody, importance: 0.5 })).status).toBe(401);
    expect((await request(app).put("/api/chores/new").set("Authorization", "Bearer other").send({ ...newBody, importance: 2 })).status).toBe(403);
    expect((await request(app).patch("/api/chores/furnace").set("Authorization", "Bearer other").send({ ...editBody, importance: 0.5 })).status).toBe(403);
    expect(await stored("new")).toBeUndefined();
    expect(await stored()).toEqual(original);
  });

  it("BUB-80, BUB-31: undo keeps an importance changed after the chore was marked done", async () => {
    expect((await request(app).patch("/api/chores/furnace/done").set("Cookie", cookie).send({ lastDoneDate: day(0) })).status).toBe(200);
    expect((await patch({ ...editBody, importance: 0.5 })).status).toBe(200);
    expect((await request(app).patch("/api/chores/furnace/undo").set("Cookie", cookie).send({ lastDoneDate: original.lastDoneDate })).status).toBe(200);
    expect(await stored()).toEqual({ ...original, importance: 0.5 });
  });
});
