// @vitest-environment jsdom
// H-355: Edit a chore when the job changes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";
import App from "../apps/web/src/App.vue";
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

function value(w: VueWrapper, id: string) {
  return (w.get('[data-testid="' + id + '"]').element as HTMLInputElement).value;
}

function units(w: VueWrapper) {
  return w.get('[role="radiogroup"][aria-label="Repeat unit"]').findAll('[role="radio"][aria-checked="true"]').map((e) => e.text());
}

describe("H-355 — editing a chore", () => {
  it.each(["furnace", "empty"])("BUB-74, BUB-25, BUB-75: %s details open a full-screen form with its current title and repeat", async (id) => {
    const chore = (await stored(id))!;
    const w = await openDetails(id);
    const b = button(w, "Edit chore");
    expect(b, "Edit chore button").toBeTruthy();
    expect(w.get('[data-testid="chore-details"]').element.contains(b!.element)).toBe(true);
    await click(w, "Edit chore");
    const form = w.get('[data-testid="edit-chore-form"]');
    expect(form.classes()).toContain("fullscreen-form");
    expect(form.attributes("role")).toBe("dialog");
    expect(form.attributes("aria-modal")).toBe("true");
    expect(form.get("h2").text()).toBe("Edit chore");
    expect(w.find('[data-testid="chore-details"]').exists()).toBe(false);
    expect(value(w, "chore-title")).toBe(chore.title);
    expect(value(w, "repeat-every")).toBe(String(chore.repeat.every));
    expect(units(w)).toEqual([chore.repeat.unit[0].toUpperCase() + chore.repeat.unit.slice(1)]);
    expect(form.findAll('input[type="date"], textarea')).toHaveLength(0);
    expect(form.findAll("input")).toHaveLength(2);
    expect(document.activeElement).toBe(form.get("h2").element);
  });

  it.each([
    { every: 4, unit: "days", unitLabel: "Days", label: "Every 4 days", due: "Feb 4, 2027" },
    { every: 2, unit: "weeks", unitLabel: "Weeks", label: "Every 2 weeks", due: "Feb 14, 2027" },
    { every: 1, unit: "months", unitLabel: "Months", label: "Every month", due: "Feb 28, 2027" },
  ] as const)("BUB-4, BUB-22, BUB-23, BUB-18, BUB-75: saving every $every $unit changes only the title and repeat", async ({ every, unit, unitLabel, label, due }) => {
    const w = await openEditor();
    // Changes saved elsewhere while the form is open must survive.
    const concurrent = { ...original, notes: "Newer notes", lastDoneDate: "2027-01-31", importance: 3 };
    await store.save(concurrent);
    await w.get('[data-testid="chore-title"]').setValue("  Replace furnace filter  ");
    await w.get('[data-testid="repeat-every"]').setValue(every);
    await w.get('[data-testid="repeat-unit-' + unit + '"]').trigger("click");
    await click(w, "Save changes");

    const expected = { ...concurrent, title: "Replace furnace filter", repeat: { every, unit } };
    expect(await stored()).toEqual(expected);
    expect(await stored("empty")).toEqual(other);
    expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe("furnace");
    expect(w.get('[data-testid="details-title"]').text()).toBe(expected.title);
    expect(w.get('[data-testid="details-repeats"]').text()).toContain(label);
    await w.get('[data-testid="details-back"]').trigger("click");
    await settle();
    expect(w.get('[data-testid="main-screen"]').text()).toContain(expected.title);
    expect(w.get('[data-testid="main-screen"]').text()).not.toContain(original.title);

    const reopened = await openEditor();
    expect(value(reopened, "chore-title")).toBe(expected.title);
    expect(value(reopened, "repeat-every")).toBe(String(every));
    expect(units(reopened)).toEqual([unitLabel]);
    await click(reopened, "Cancel");
    expect(reopened.get('[data-testid="details-next-due"]').text()).toContain(due);
    expect(reopened.get('[data-testid="details-last-done"]').text()).toContain("Jan 31, 2027");
  });

  it("BUB-18, BUB-23, BUB-100: after saving a new repeat, the details and main view show the updated chore", async () => {
    const done = { ...original, lastDoneDate: "2026-12-01", repeat: { every: 10, unit: "days" as const } };
    await store.save(done);
    const w = await openEditor();
    await w.get('[data-testid="repeat-every"]').setValue(30);
    await click(w, "Save changes");
    expect(w.get('[data-testid="details-title"]').text()).toBe(original.title);
    expect(w.get('[data-testid="details-repeats"]').text()).toContain("Every 30 days");
    expect(w.get('[data-testid="details-next-due"]').text()).toContain("Dec 31, 2026");
    expect(w.get('[data-testid="details-last-done"]').text()).toContain("Dec 1, 2026");
    expect(document.activeElement).toBe(button(w, "Edit chore")!.element);
    expect(await stored()).toEqual({ ...done, repeat: { every: 30, unit: "days" } });
  });

  it("BUB-22, BUB-23, BUB-101: editing a chore never done keeps its first due date", async () => {
    const w = await openEditor("empty");
    await w.get('[data-testid="chore-title"]').setValue("<img src=x onerror=alert(1)>");
    await w.get('[data-testid="repeat-every"]').setValue(2);
    await w.get('[data-testid="repeat-unit-weeks"]').trigger("click");
    await click(w, "Save changes");
    expect(await stored("empty")).toEqual({
      ...other,
      title: "<img src=x onerror=alert(1)>",
      repeat: { every: 2, unit: "weeks" },
    });
    expect(w.get('[data-testid="details-title"]').text()).toBe("<img src=x onerror=alert(1)>");
    expect(w.get('[data-testid="details-title"]').find("img").exists()).toBe(false);
    expect(w.get('[data-testid="details-next-due"]').text()).toContain("Apr 1, 2027");
    expect(w.get('[data-testid="details-last-done"]').text()).toContain("Not done yet");
    expect(await stored()).toEqual(original);
  });

  it.each(["furnace", "empty"])("BUB-23, BUB-100, BUB-101: changing the repeat of %s updates its bubble weight", async (id) => {
    const chore: HomeMaintenanceChore = id === "furnace"
      ? { ...original, importance: 1, lastDoneDate: day(-32), repeat: { every: 20, unit: "days" } }
      : { ...other, firstDueDate: day(-12), repeat: { every: 20, unit: "days" } };
    await store.delete(id === "furnace" ? "empty" : "furnace");
    await store.save(chore);
    let w = await openApp();
    expect(w.get('[data-testid="bubble"][data-id="' + id + '"]').attributes("data-weight")).toBe("8.000");
    w = await openEditor(id);
    await w.get('[data-testid="repeat-every"]').setValue(40);
    await click(w, "Save changes");
    await w.get('[data-testid="details-back"]').trigger("click");
    await settle();
    // Done 32 days ago: 32/40 of the interval. First due 12 days ago: 52/40 of the interval.
    expect(w.get('[data-testid="bubble"][data-id="' + id + '"]').attributes("data-weight")).toBe(id === "furnace" ? "0.500" : "2.828");
  });

  it.each(["Cancel", "Escape"])("BUB-76, BUB-75: canceling an edit with %s keeps the chore as it was", async (how) => {
    const w = await openEditor();
    await w.get('[data-testid="chore-title"]').setValue("Discard this title");
    await w.get('[data-testid="repeat-every"]').setValue(7);
    await w.get('[data-testid="repeat-unit-days"]').trigger("click");
    if (how === "Cancel") await click(w, "Cancel");
    else {
      await w.get('[data-testid="edit-chore-form"]').trigger("keydown", { key: "Escape" });
      await settle();
    }
    expect(writes).toEqual([]);
    expect(await stored()).toEqual(original);
    expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe("furnace");
    expect(w.get('[data-testid="details-title"]').text()).toBe(original.title);
    expect(w.get('[data-testid="details-repeats"]').text()).toContain("Every 3 months");
    expect(document.activeElement).toBe(button(w, "Edit chore")!.element);

    await click(w, "Edit chore");
    expect(value(w, "chore-title")).toBe(original.title);
    expect(value(w, "repeat-every")).toBe("3");
    expect(units(w)).toEqual(["Months"]);
  });

  it("BUB-76: canceling after a failed save keeps the previously saved chore", async () => {
    const w = await openEditor();
    failNextWrite = true;
    await w.get('[data-testid="chore-title"]').setValue("Unsaved title");
    await w.get('[data-testid="repeat-every"]').setValue(5);
    await click(w, "Save changes");
    expect(w.get('[role="alert"]').text()).toContain("could not be saved");
    expect(value(w, "chore-title")).toBe("Unsaved title");
    expect(value(w, "repeat-every")).toBe("5");
    expect(await stored()).toEqual(original);
    await click(w, "Cancel");
    expect(await stored()).toEqual(original);
    expect(w.get('[data-testid="details-title"]').text()).toBe(original.title);
  });

  it.each([
    { title: "   ", every: 1, unit: "days", message: "Give the chore a title." },
    { title: "a".repeat(101), every: 1, unit: "days", message: "at most 100 characters" },
    { title: "Valid", every: 0, unit: "days", message: "whole number" },
    { title: "Valid", every: 1.5, unit: "weeks", message: "whole number" },
    { title: "Valid", every: "", unit: "weeks", message: "whole number" },
    { title: "Valid", every: 3651, unit: "days", message: "at most every 10 years" },
    { title: "Valid", every: 522, unit: "weeks", message: "at most every 10 years" },
    { title: "Valid", every: 121, unit: "months", message: "at most every 10 years" },
  ])("BUB-14, BUB-65, BUB-66: the edit form refuses title length or repeat like $title / $every $unit", async (c) => {
    const w = await openEditor();
    await w.get('[data-testid="chore-title"]').setValue(c.title);
    await w.get('[data-testid="repeat-every"]').setValue(c.every);
    await w.get('[data-testid="repeat-unit-' + c.unit + '"]').trigger("click");
    // Submit directly so the form's own checks also cover inputs the browser would stop.
    await w.get('[data-testid="edit-chore-form"] form').trigger("submit");
    await settle();
    expect(w.get('[role="alert"]').text()).toContain(c.message);
    expect(writes).toEqual([]);
    expect(await stored()).toEqual(original);
  });

  it("BUB-65, BUB-66: the edit form accepts 100 characters and a repeat every 10 years", async () => {
    const w = await openEditor();
    const title = "🫧".repeat(100);
    await w.get('[data-testid="chore-title"]').setValue(" " + title + " ");
    await w.get('[data-testid="repeat-every"]').setValue(521);
    await w.get('[data-testid="repeat-unit-weeks"]').trigger("click");
    await click(w, "Save changes");
    expect(await stored()).toEqual({ ...original, title, repeat: { every: 521, unit: "weeks" } });
  });

  it("BUB-76: the form prevents duplicate saves and canceling while a save is in progress", async () => {
    const w = await openEditor();
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
      if (init?.method === "PATCH") await gate;
      return realFetch(input, init);
    }));
    await w.get('[data-testid="edit-chore-form"] form').trigger("submit");
    await settle();
    expect(button(w, "Cancel")!.attributes("disabled")).toBeDefined();
    await w.get('[data-testid="edit-chore-form"] form').trigger("submit");
    await w.get('[data-testid="edit-chore-form"]').trigger("keydown", { key: "Escape" });
    expect(w.find('[data-testid="edit-chore-form"]').exists()).toBe(true);
    release();
    await settle();
    expect(writes).toHaveLength(1);
    expect(w.find('[data-testid="chore-details"]').exists()).toBe(true);
  });

  it("BUB-2: an expired sign-in while saving an edit closes the form", async () => {
    const w = await openEditor();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401, headers: { "Content-Type": "application/json" } })));
    await click(w, "Save changes");
    expect(w.find('[data-testid="signin-screen"]').exists()).toBe(true);
    expect(w.find('[data-testid="edit-chore-form"]').exists()).toBe(false);
    expect(await stored()).toEqual(original);
  });

  it("BUB-24, BUB-67: notes stay editable through the separate Edit notes button", async () => {
    const w = await openEditor();
    await w.get('[data-testid="chore-title"]').setValue("New title");
    await click(w, "Save changes");
    await click(w, "Edit notes");
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe(original.notes);
    await click(w, "Cancel");
    expect(document.activeElement).toBe(button(w, "Edit notes")!.element);
  });
});

describe("H-355 — edit chore API", () => {
  const valid = { title: "Replace filter", repeat: { every: 2, unit: "weeks" } };
  const patch = (body: unknown, id = "furnace") =>
    request(app).patch("/api/chores/" + id).set("Cookie", cookie).send(body as object);

  it("BUB-4, BUB-22, BUB-23: the server updates only the title and repeat of an existing chore", async () => {
    const res = await patch({
      ...valid,
      title: "  Replace filter  ",
      repeat: { every: 2, unit: "weeks", extra: "ignored" },
      notes: "Overwritten",
      lastDoneDate: null,
      firstDueDate: "2030-01-01",
      id: "other-id",
    });
    expect(res.status).toBe(200);
    expect(res.body.chore).toEqual({ ...original, ...valid });
    expect(await stored()).toEqual({ ...original, ...valid });
    expect(await stored("empty")).toEqual(other);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect((await patch(valid, "missing")).status).toBe(404);
    expect(await stored("missing")).toBeUndefined();
  });

  it.each([
    {},
    { title: "Only a title" },
    { repeat: { every: 1, unit: "days" } },
    { ...valid, title: "" },
    { ...valid, title: "   " },
    { ...valid, title: 42 },
    { ...valid, title: "a".repeat(101) },
    { ...valid, repeat: null },
    { ...valid, repeat: "weekly" },
    { ...valid, repeat: { every: 0, unit: "days" } },
    { ...valid, repeat: { every: -1, unit: "days" } },
    { ...valid, repeat: { every: 1.5, unit: "days" } },
    { ...valid, repeat: { every: "2", unit: "days" } },
    { ...valid, repeat: { every: 1, unit: "years" } },
    { ...valid, repeat: { every: 3651, unit: "days" } },
    { ...valid, repeat: { every: 522, unit: "weeks" } },
    { ...valid, repeat: { every: 121, unit: "months" } },
  ])("BUB-14, BUB-15, BUB-65, BUB-66: the server rejects an invalid edit %j", async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(await stored()).toEqual(original);
  });

  it.each([
    ["days", 3650],
    ["weeks", 521],
    ["months", 120],
  ])("BUB-65, BUB-66: the server accepts an edit at the limits for %s", async (unit, every) => {
    const change = { title: "a".repeat(100), repeat: { every, unit } };
    expect((await patch(change)).status).toBe(200);
    expect(await stored()).toEqual({ ...original, ...change });
  });

  it("BUB-3, BUB-22, BUB-23: only the owner can edit a chore's title and repeat", async () => {
    const anon = await request(app).patch("/api/chores/furnace").send(valid);
    expect(anon.status).toBe(401);
    const stranger = await request(app)
      .patch("/api/chores/furnace")
      .set("Authorization", "Bearer other")
      .send(valid);
    expect(stranger.status).toBe(403);
    expect(await stored()).toEqual(original);
  });
});
