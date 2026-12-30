// @vitest-environment jsdom
// H-354: Keep how-to notes with a chore.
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

async function edit(id = "furnace") {
  const w = await openDetails(id);
  await click(w, "Edit notes");
  expect(w.findAll("textarea")).toHaveLength(1);
  return w;
}

async function stored(id = "furnace") {
  return (await store.list()).find((c) => c.id === id);
}

async function openAdd() {
  const w = await openApp();
  await w.get('[data-testid="add-chore-button"]').trigger("click");
  await w.get('[data-testid="chore-title"]').setValue("Replace water filter");
  await w.get('[data-testid="first-due"]').setValue("2027-03-15");
  return w;
}

describe("H-354 — writing notes when adding a chore", () => {
  it("BUB-21, BUB-45: the owner can add optional notes with a new chore and read them after reopening", async () => {
    const w = await openAdd();
    const form = w.get('[data-testid="add-chore-form"]');
    const field = form.get("textarea");
    expect((field.element as HTMLTextAreaElement).required).toBe(false);
    expect((field.element as HTMLTextAreaElement).value).toBe("");
    const label = form.findAll("label").find((l) => l.attributes("for") === field.attributes("id"));
    expect(label?.text()).toContain("Notes / how-to");
    const notes = "The filter is behind the lower grille.\n1. Twist left.\nSee https://example.com/filter";
    await field.setValue(notes);
    await form.get("form").trigger("submit");
    await settle();
    const added = (await store.list()).find((c) => c.title === "Replace water filter")!;
    expect(added.notes).toBe(notes);

    const reopened = await openDetails(added.id);
    const shown = reopened.get('[data-testid="details-notes"]');
    expect(shown.text()).toContain("The filter is behind the lower grille.");
    expect(shown.text()).toContain("https://example.com/filter");
    expect(shown.findAll("a")).toHaveLength(0);
  });

  it("BUB-21: the owner can add a chore and leave its notes empty", async () => {
    const w = await openAdd();
    expect(w.get('[data-testid="add-chore-form"]').find("textarea").exists()).toBe(true);
    await w.get('[data-testid="add-chore-form"] form').trigger("submit");
    await settle();
    expect((await store.list()).find((c) => c.title === "Replace water filter")?.notes).toBe("");
  });

  it("BUB-21, BUB-24: notes have no length limit when adding or editing", async () => {
    const w = await openAdd();
    const notes = "Long instructions. ".repeat(1000);
    const field = w.get('[data-testid="add-chore-form"] textarea');
    expect(field.attributes("maxlength")).toBeUndefined();
    await field.setValue(notes);
    await w.get('[data-testid="add-chore-form"] form').trigger("submit");
    await settle();
    expect((await store.list()).find((c) => c.title === "Replace water filter")?.notes).toBe(notes);

    const e = await edit();
    expect(e.get("textarea").attributes("maxlength")).toBeUndefined();
    await e.get("textarea").setValue(notes);
    await click(e, "Save changes");
    expect((await stored())?.notes).toBe(notes);
  });
});

describe("H-354 — editing notes from a chore's details", () => {
  it("BUB-67, BUB-25: Edit notes opens that chore's full saved notes in a full-screen notes-only form", async () => {
    for (const id of ["furnace", "empty"]) {
      const w = await openDetails(id);
      const b = button(w, "Edit notes");
      expect(b, "every chore's details have Edit notes").toBeTruthy();
      expect(w.get('[data-testid="chore-details"]').element.contains(b!.element)).toBe(true);
      await click(w, "Edit notes");
      const form = w.get('[data-testid="edit-notes-form"]');
      expect(form.classes()).toContain("fullscreen-form");
      expect(form.attributes("role")).toBe("dialog");
      expect(form.text()).toContain((await stored(id))!.title);
      expect(w.find('[data-testid="chore-details"]').exists()).toBe(false);
      expect(w.find('[data-testid="main-screen"]').exists()).toBe(false);
      expect(form.findAll("input, select")).toHaveLength(0);
      expect(form.findAll("textarea")).toHaveLength(1);
      expect((form.get("textarea").element as HTMLTextAreaElement).value).toBe((await stored(id))!.notes);
    }
  });

  it("BUB-24, BUB-45: the owner can edit notes, and only the notes change", async () => {
    const w = await edit();
    // Another change saved while the form is open must survive saving the notes.
    await store.save({ ...original, title: "Check and replace furnace filter", lastDoneDate: "2026-12-29" });
    await w.get("textarea").setValue("1. Turn off the heating.\n2. Install a new filter.");
    await click(w, "Save changes");

    expect(await stored()).toEqual({
      ...original,
      title: "Check and replace furnace filter",
      lastDoneDate: "2026-12-29",
      notes: "1. Turn off the heating.\n2. Install a new filter.",
    });
    expect(await stored("empty")).toEqual(other);
    expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe("furnace");
    expect(w.get('[data-testid="details-notes"]').text()).toContain("Install a new filter.");

    const reopened = await edit();
    expect((reopened.get("textarea").element as HTMLTextAreaElement).value).toBe(
      "1. Turn off the heating.\n2. Install a new filter."
    );
  });

  it("BUB-24: the owner can write notes for a chore that has none and clear existing notes", async () => {
    let w = await edit("empty");
    await w.get("textarea").setValue("Use a stable ladder.");
    await click(w, "Save changes");
    expect(await stored("empty")).toEqual({ ...other, notes: "Use a stable ladder." });

    w = await edit("furnace");
    await w.get("textarea").setValue("");
    await click(w, "Save changes");
    expect(await stored()).toEqual({ ...original, notes: "" });
    expect(w.find('[data-testid="details-notes"]').exists()).toBe(false);
    expect(button(w, "Edit notes")).toBeTruthy();
  });

  it.each(["Cancel", "Escape"])("BUB-68: canceling a change to a chore's notes with %s keeps the notes as they were", async (how) => {
    const w = await edit();
    await w.get("textarea").setValue("This change is discarded.");
    if (how === "Cancel") await click(w, "Cancel");
    else {
      await w.get('[data-testid="edit-notes-form"]').trigger("keydown", { key: "Escape" });
      await settle();
    }
    expect(writes).toEqual([]);
    expect(await stored()).toEqual(original);
    expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe("furnace");
    expect(w.get('[data-testid="details-notes"]').text()).toContain("Turn off the furnace.");
    expect(w.text()).not.toContain("This change is discarded.");

    await click(w, "Edit notes");
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe(original.notes);
  });

  it("BUB-68: canceling after a failed save keeps the previously saved notes", async () => {
    const w = await edit();
    await w.get("textarea").setValue("Unsaved instructions");
    failNextWrite = true;
    await click(w, "Save changes");
    expect(w.get('[role="alert"]').text()).toContain("could not be saved");
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe("Unsaved instructions");
    expect(await stored()).toEqual(original);
    await click(w, "Cancel");
    expect(await stored()).toEqual(original);
    expect(w.get('[data-testid="details-notes"]').text()).toContain("Turn off the furnace.");
  });
});

describe("H-354 — showing numbered steps", () => {
  it("BUB-69: lines in a chore's notes that start with a number followed by a period show as numbered steps", async () => {
    await store.save({
      ...original,
      notes: [
        "Repeats: every 3 months",
        "",
        "How to:",
        "Before starting, find a new filter.",
        "1. Turn off the furnace.",
        "2. Remove the old filter.",
        "Caution: the system may be hot.",
        "3. Install the new filter.",
        "5. Check the airflow.",
        "4 filters are kept in storage.",
        "6) This is not written with a period.",
        "See step 7. if needed.",
      ].join("\n"),
    });
    const w = await openDetails();
    const notes = w.get('[data-testid="details-notes"]');
    const lists = notes.findAll("ol").map((ol) => ({
      start: ol.attributes("start"),
      items: ol.findAll("li").map((li) => li.text()),
    }));
    expect(lists).toEqual([
      { start: "1", items: ["Turn off the furnace.", "Remove the old filter."] },
      { start: "3", items: ["Install the new filter."] },
      { start: "5", items: ["Check the airflow."] },
    ]);
    expect(notes.findAll("p").map((p) => p.text())).toEqual([
      "Before starting, find a new filter.",
      "Caution: the system may be hot.",
      "4 filters are kept in storage.",
      "6) This is not written with a period.",
      "See step 7. if needed.",
    ]);
  });
});

describe("H-354 — notes API", () => {
  const patch = (body: unknown, id = "furnace") =>
    request(app).patch("/api/chores/" + id + "/notes").set("Cookie", cookie).send(body as object);

  it("BUB-24: the server updates only the notes of an existing chore", async () => {
    const res = await patch({ notes: "New instructions", title: "Changed title", lastDoneDate: null });
    expect(res.status).toBe(200);
    expect(res.body.chore).toEqual({ ...original, notes: "New instructions" });
    expect(await stored()).toEqual({ ...original, notes: "New instructions" });
    expect((await patch({ notes: "Missing" }, "missing")).status).toBe(404);
    expect(await stored("missing")).toBeUndefined();
    const headers = await patch({ notes: "Again" });
    expect(headers.headers["cache-control"]).toBe("no-store");
  });

  it.each([{}, { notes: null }, { notes: 42 }, { notes: ["a"] }])("BUB-24: the server rejects invalid notes %j", async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(await stored()).toEqual(original);
  });

  it("BUB-3, BUB-24: only the owner can edit a chore's notes", async () => {
    const anon = await request(app).patch("/api/chores/furnace/notes").send({ notes: "Changed" });
    expect(anon.status).toBe(401);
    const stranger = await request(app)
      .patch("/api/chores/furnace/notes")
      .set("Authorization", "Bearer other")
      .send({ notes: "Changed" });
    expect(stranger.status).toBe(403);
    expect(await stored()).toEqual(original);
  });
});
