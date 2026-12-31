// @vitest-environment jsdom
// H-357: Schedule chores for a fixed time of year.
// Pins BUB-88 to BUB-95 and BUB-98, and checks BUB-19, BUB-75, BUB-76, BUB-79, and BUB-80 for these chores.
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import request from "supertest";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";
import App from "../apps/web/src/App.vue";
import type { HomeMaintenanceChore } from "../packages/adapter-home-maintenance/src/index";

const OWNER = "owner@example.com";
// 15:00 UTC is still December 30 in New York, so "today" is 2026-12-30 in both zones.
const NOW = new Date("2026-12-30T15:00:00Z");
const TODAY = "2026-12-30";
const PRIMARY = { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 };

type Chore = HomeMaintenanceChore & { scheduledDueDate?: string };

const interval: Chore = {
  id: "furnace",
  title: "Check furnace filter",
  repeat: { every: 3, unit: "months" },
  firstDueDate: "2026-12-15",
  lastDoneDate: "2026-09-15",
  notes: "Keep these notes",
};
const spring: Chore = {
  id: "hose",
  title: "Reopen outdoor hose bibs",
  repeat: { unit: "year", month: 4, day: 1 } as any,
  firstDueDate: "2027-04-01",
  scheduledDueDate: "2027-04-01",
  lastDoneDate: null,
  notes: "Spring notes",
};
const leap: Chore = {
  id: "leap",
  title: "Leap day chore",
  repeat: { unit: "year", month: 2, day: 29 } as any,
  firstDueDate: "2027-02-28",
  scheduledDueDate: "2027-02-28",
  lastDoneDate: null,
  notes: "",
};

let store: MemoryChoreStore;
let api: ReturnType<typeof createApp>;
let cookie: string[];
let wrapper: VueWrapper | undefined;

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await flushPromises();
    await nextTick();
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("scrollTo", vi.fn());
  store = new MemoryChoreStore([interval, spring, leap] as HomeMaintenanceChore[]);
  api = createApp({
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
  const login = await request(api).post("/api/auth/google").send({ idToken: "owner" });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toLowerCase() as "get" | "put" | "patch" | "post" | "delete";
    const req = request(api)[method](url).set("Cookie", cookie);
    if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
    const res = await req;
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

async function openApp() {
  wrapper?.unmount();
  wrapper = mount(App, { attachTo: document.body });
  await settle();
  return wrapper;
}

function choreEl(w: VueWrapper, id: string) {
  return w.findAll('[data-testid="bubble"], [data-testid="list-item"]').find((e) => e.attributes("data-id") === id);
}

async function openDetails(id: string) {
  const w = await openApp();
  const target = choreEl(w, id);
  expect(target, "chore " + id + " is on the main view").toBeTruthy();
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

async function stored(id: string): Promise<Chore> {
  return (await store.list()).find((c) => c.id === id) as Chore;
}

async function openAdd() {
  const w = await openApp();
  await w.get('[data-testid="add-chore-button"]').trigger("click");
  await settle();
  expect(w.find('[data-testid="add-chore-form"]').exists()).toBe(true);
  return w;
}

async function openEditor(id: string) {
  const w = await openDetails(id);
  await click(w, "Edit chore");
  expect(w.find('[data-testid="edit-chore-form"]').exists(), "edit chore form is open").toBe(true);
  return w;
}

async function chooseYearly(w: VueWrapper, month: number, day: number) {
  const choice = w.find('[data-testid="repeat-kind-year"]');
  expect(choice.exists(), "form offers a time of year").toBe(true);
  await choice.trigger("click");
  await settle();
  await w.get('[data-testid="year-month"]').setValue(String(month));
  await settle();
  await w.get('[data-testid="year-day"]').setValue(String(day));
  await settle();
}

function selected(w: VueWrapper, id: string) {
  return (w.get('[data-testid="' + id + '"]').element as HTMLSelectElement).value;
}

async function holdDone(w: VueWrapper, id: string) {
  const el = choreEl(w, id);
  expect(el, "chore " + id + " is on the main view").toBeTruthy();
  await el!.trigger("pointerdown", PRIMARY);
  await new Promise((r) => setTimeout(r, 1100));
  await el!.trigger("pointerup", PRIMARY);
  await settle();
}

describe("H-357 — choosing a fixed time of year", () => {
  it("BUB-88, BUB-19: when adding a chore, the form lets the owner choose a month and day for it to repeat every year", async () => {
    const w = await openAdd();
    expect(w.find('[data-testid="repeat-kind-interval"]').exists()).toBe(true);
    await chooseYearly(w, 4, 1);
    const days = w.get('[data-testid="year-day"]').findAll("option").map((o) => o.text());
    expect(days).toContain("30");
    await w.get('[data-testid="year-month"]').setValue("2");
    await settle();
    const febDays = w.get('[data-testid="year-day"]').findAll("option").map((o) => (o.element as HTMLOptionElement).value);
    expect(febDays).toContain("29");
    expect(febDays).not.toContain("30");
  });

  it("BUB-90: when adding a chore that repeats every chosen number of days, weeks, or months, the form asks when it is first due, and a fixed-time-of-year chore is not asked", async () => {
    const w = await openAdd();
    expect(w.find('[data-testid="first-due"]').exists()).toBe(true);
    await chooseYearly(w, 10, 15);
    expect(w.find('[data-testid="first-due"]').exists()).toBe(false);
    await w.get('[data-testid="repeat-kind-interval"]').trigger("click");
    await settle();
    expect(w.find('[data-testid="first-due"]').exists()).toBe(true);
  });

  it("BUB-92, BUB-4: a new fixed-time-of-year chore is first due the first time its month and day comes on or after the day it is added", async () => {
    const w = await openAdd();
    await w.get('[data-testid="chore-title"]').setValue("Winterize outdoor hose bibs");
    await chooseYearly(w, 10, 15);
    await w.get('[data-testid="save-chore"]').trigger("submit");
    await settle();
    const saved = (await store.list()).find((c) => c.title === "Winterize outdoor hose bibs") as Chore;
    expect(saved).toBeTruthy();
    expect(saved.repeat).toEqual({ unit: "year", month: 10, day: 15 });
    expect(saved.scheduledDueDate).toBe("2027-10-15");
    expect(saved.lastDoneDate ?? null).toBeNull();

    const again = await openAdd();
    await again.get('[data-testid="chore-title"]').setValue("Due today");
    await chooseYearly(again, 12, 30);
    await again.get('[data-testid="save-chore"]').trigger("submit");
    await settle();
    const today = (await store.list()).find((c) => c.title === "Due today") as Chore;
    expect(today.scheduledDueDate).toBe(TODAY);
  });

  it("BUB-91: a new chore that repeats every chosen number of days, weeks, or months is first due on the date the owner chose", async () => {
    const w = await openAdd();
    await w.get('[data-testid="chore-title"]').setValue("Clean range hood filter");
    await w.get('[data-testid="repeat-every"]').setValue("3");
    await w.get('[data-testid="repeat-unit-months"]').trigger("click");
    await w.get('[data-testid="first-due"]').setValue("2027-02-01");
    await w.get('[data-testid="save-chore"]').trigger("submit");
    await settle();
    const saved = (await store.list()).find((c) => c.title === "Clean range hood filter") as Chore;
    expect(saved.firstDueDate).toBe("2027-02-01");
    expect(saved.repeat).toEqual({ every: 3, unit: "months" });
  });

  it("BUB-89, BUB-75: when editing a chore, the form lets the owner choose a month and day, and starts with the chore's current time of year", async () => {
    const w = await openEditor("furnace");
    expect(w.find('[data-testid="repeat-kind-year"]').exists()).toBe(true);
    expect(w.get('[data-testid="repeat-kind-interval"]').attributes("aria-checked")).toBe("true");

    const y = await openEditor("hose");
    expect(y.get('[data-testid="repeat-kind-year"]').attributes("aria-checked")).toBe("true");
    expect(selected(y, "year-month")).toBe("4");
    expect(selected(y, "year-day")).toBe("1");
    expect((y.get('[data-testid="chore-title"]').element as HTMLInputElement).value).toBe(spring.title);
  });

  it("BUB-76: canceling an edit to a fixed time of year keeps the chore as it was", async () => {
    const w = await openEditor("hose");
    await w.get('[data-testid="year-month"]').setValue("6");
    await settle();
    await click(w, "Cancel");
    expect(await stored("hose")).toEqual(spring);
  });
});

describe("H-357 — editing to a fixed time of year", () => {
  it("BUB-93: when an edit gives a chore a different fixed time of year, it is next due the first time that month and day comes on or after the day of the edit", async () => {
    const w = await openEditor("furnace");
    await chooseYearly(w, 5, 1);
    await click(w, "Save changes");
    const saved = await stored("furnace");
    expect(saved.repeat).toEqual({ unit: "year", month: 5, day: 1 });
    expect(saved.scheduledDueDate).toBe("2027-05-01");
    expect(saved.lastDoneDate).toBe(interval.lastDoneDate);
    expect(saved.notes).toBe(interval.notes);
    expect(w.get('[data-testid="details-next-due"]').text()).toContain("May 1, 2027");

    const y = await openEditor("hose");
    await y.get('[data-testid="year-month"]').setValue("11");
    await settle();
    await click(y, "Save changes");
    expect((await stored("hose")).scheduledDueDate).toBe("2027-11-01");
  });

  it("BUB-93: editing only the title of a fixed-time-of-year chore keeps its next due date", async () => {
    await store.markDone("hose", "2026-03-01");
    // Done early in 2026 for April 1, 2026 would move the due date on; set up a later due date directly.
    const before = await stored("hose");
    await store.save({ ...before, scheduledDueDate: "2027-04-01", lastDoneDate: "2026-03-01" } as HomeMaintenanceChore);
    const w = await openEditor("hose");
    await w.get('[data-testid="chore-title"]').setValue("Turn on outdoor hose bibs");
    await click(w, "Save changes");
    const saved = await stored("hose");
    expect(saved.title).toBe("Turn on outdoor hose bibs");
    expect(saved.scheduledDueDate).toBe("2027-04-01");
  });

  it("BUB-93: choosing the same fixed time of year again keeps the next due date", async () => {
    const before = await stored("hose");
    await store.save({ ...before, scheduledDueDate: "2028-04-01", lastDoneDate: "2027-03-01" } as HomeMaintenanceChore);
    const w = await openEditor("hose");
    await w.get('[data-testid="year-day"]').setValue("1");
    await click(w, "Save changes");
    expect((await stored("hose")).scheduledDueDate).toBe("2028-04-01");
  });

  it("BUB-18: switching a done fixed-time-of-year chore back to days, weeks, or months makes it next due one interval after it was last done", async () => {
    const before = await stored("hose");
    await store.save({ ...before, lastDoneDate: "2026-12-01", scheduledDueDate: "2027-04-01" } as HomeMaintenanceChore);
    const w = await openEditor("hose");
    await w.get('[data-testid="repeat-kind-interval"]').trigger("click");
    await settle();
    await w.get('[data-testid="repeat-every"]').setValue("2");
    await w.get('[data-testid="repeat-unit-weeks"]').trigger("click");
    await click(w, "Save changes");
    const saved = await stored("hose");
    expect(saved.repeat).toEqual({ every: 2, unit: "weeks" });
    expect(w.get('[data-testid="details-next-due"]').text()).toContain("Dec 15, 2026");
  });

  it("BUB-101: switching a never-done fixed-time-of-year chore back to days, weeks, or months keeps its next due date", async () => {
    const w = await openEditor("hose");
    await w.get('[data-testid="repeat-kind-interval"]').trigger("click");
    await settle();
    await w.get('[data-testid="repeat-every"]').setValue("6");
    await w.get('[data-testid="repeat-unit-months"]').trigger("click");
    await click(w, "Save changes");
    const saved = await stored("hose");
    expect(saved.repeat).toEqual({ every: 6, unit: "months" });
    expect(saved.firstDueDate).toBe("2027-04-01");
    expect(w.get('[data-testid="details-next-due"]').text()).toContain("Apr 1, 2027");
  });
});

describe("H-357 — marking a fixed-time-of-year chore done", () => {
  async function markViaApi(id: string, day: string) {
    const res = await request(api).patch("/api/chores/" + id + "/done").set("Cookie", cookie).send({ lastDoneDate: day });
    expect(res.status).toBe(200);
    return res.body.chore as Chore;
  }

  it("BUB-94: done early, on time, or late, a fixed-time-of-year chore is next due the first time its month and day comes after both days", async () => {
    expect((await markViaApi("hose", "2027-02-10")).scheduledDueDate).toBe("2028-04-01");
    await store.save(spring as HomeMaintenanceChore);
    expect((await markViaApi("hose", "2027-04-01")).scheduledDueDate).toBe("2028-04-01");
    await store.save(spring as HomeMaintenanceChore);
    expect((await markViaApi("hose", "2027-06-15")).scheduledDueDate).toBe("2028-04-01");
    await store.save(spring as HomeMaintenanceChore);
    expect((await markViaApi("hose", "2028-05-01")).scheduledDueDate).toBe("2029-04-01");
  });

  it("BUB-94: holding a fixed-time-of-year bubble marks it done and moves its next due date to next year", async () => {
    const w = await openApp();
    await holdDone(w, "hose");
    const saved = await stored("hose");
    expect(saved.lastDoneDate).toBe(TODAY);
    // Done early, on December 30, 2026, before its April 1, 2027 due date.
    expect(saved.scheduledDueDate).toBe("2028-04-01");
    const d = await openDetails("hose");
    expect(d.get('[data-testid="details-next-due"]').text()).toContain("Apr 1, 2028");
  });

  it("BUB-94: a fixed-time-of-year chore due later this coming year and done today is next due the year after", async () => {
    const before = await stored("hose");
    await store.save({ ...before, scheduledDueDate: "2026-12-31", repeat: { unit: "year", month: 12, day: 31 } } as any);
    const w = await openApp();
    await holdDone(w, "hose");
    expect((await stored("hose")).scheduledDueDate).toBe("2027-12-31");
  });

  it("BUB-95: in years without February 29, a chore set for February 29 is due on February 28", async () => {
    const d = await openDetails("leap");
    expect(d.get('[data-testid="details-next-due"]').text()).toContain("Feb 28, 2027");
    const done = await markViaApi("leap", "2027-02-28");
    expect(done.scheduledDueDate).toBe("2028-02-29");
    const again = await markViaApi("leap", "2028-02-29");
    expect(again.scheduledDueDate).toBe("2029-02-28");
  });

  it("BUB-79: Undo restores when a fixed-time-of-year chore was last done and its next due date", async () => {
    const before = await stored("hose");
    await store.save({ ...before, scheduledDueDate: "2026-12-31", repeat: { unit: "year", month: 12, day: 31 } } as any);
    const w = await openApp();
    await holdDone(w, "hose");
    expect((await stored("hose")).scheduledDueDate).toBe("2027-12-31");
    const undo = button(w, "Undo");
    expect(undo, "Undo shows").toBeTruthy();
    await undo!.trigger("click");
    await settle();
    const saved = await stored("hose");
    expect(saved.lastDoneDate ?? null).toBeNull();
    expect(saved.scheduledDueDate).toBe("2026-12-31");
  });

  it("BUB-80: Undo keeps a different fixed time of year saved after the chore was marked done", async () => {
    const w = await openApp();
    await holdDone(w, "hose");
    const edit = await request(api).patch("/api/chores/hose").set("Cookie", cookie)
      .send({ title: spring.title, repeat: { unit: "year", month: 5, day: 2 }, editedOn: TODAY });
    expect(edit.status).toBe(200);
    const undo = await request(api).patch("/api/chores/hose/undo").set("Cookie", cookie).send({ lastDoneDate: null });
    expect(undo.status).toBe(200);
    const saved = await stored("hose");
    expect(saved.lastDoneDate ?? null).toBeNull();
    expect(saved.repeat).toEqual({ unit: "year", month: 5, day: 2 });
    expect(saved.scheduledDueDate).toBe("2027-05-02");
  });
});

describe("H-357 — details and saving", () => {
  it("BUB-98, BUB-46: a fixed-time-of-year chore's details show the month and day it repeats each year", async () => {
    const d = await openDetails("hose");
    expect(d.get('[data-testid="details-repeats"]').text()).toContain("April 1");
    const l = await openDetails("leap");
    expect(l.get('[data-testid="details-repeats"]').text()).toContain("February 29");
  });

  it("BUB-3: the server rejects a time of year that is not a real month and day, and only the owner can save one", async () => {
    for (const repeat of [
      { unit: "year", month: 2, day: 30 },
      { unit: "year", month: 13, day: 1 },
      { unit: "year", month: 0, day: 1 },
      { unit: "year", month: 4, day: 31 },
      { unit: "year", month: 4.5, day: 1 },
      { unit: "year", month: 4 },
    ]) {
      const add = await request(api).put("/api/chores/bad").set("Cookie", cookie).send({ title: "Bad", repeat, addedOn: TODAY });
      expect(add.status, JSON.stringify(repeat)).toBe(400);
      const edit = await request(api).patch("/api/chores/furnace").set("Cookie", cookie).send({ title: "Bad", repeat, editedOn: TODAY });
      expect(edit.status, JSON.stringify(repeat)).toBe(400);
    }
    expect(await stored("furnace")).toEqual(interval);
    const other = await request(api).post("/api/auth/google").send({ idToken: "other" });
    expect(other.status).toBe(403);
    const anon = await request(api).patch("/api/chores/furnace").send({ title: "X", repeat: { unit: "year", month: 4, day: 1 }, editedOn: TODAY });
    expect(anon.status).toBe(401);
  });

  it("BUB-92: the server sets a new fixed-time-of-year chore's first due date itself", async () => {
    const res = await request(api).put("/api/chores/new-yearly").set("Cookie", cookie)
      .send({ title: "New yearly", repeat: { unit: "year", month: 2, day: 29 }, addedOn: "2027-03-01", firstDueDate: "2030-01-01" });
    expect(res.status).toBe(200);
    expect(res.body.chore.scheduledDueDate).toBe("2028-02-29");
  });
});

describe("H-357 — review fixes", () => {
  it("BUB-80: Undo keeps the due date from later edits even if the chore was changed back to its original time of year", async () => {
    const patch = (path: string, body: object) => request(api).patch("/api/chores/hose" + path).set("Cookie", cookie).send(body);
    expect((await patch("/done", { lastDoneDate: TODAY })).status).toBe(200);
    expect((await stored("hose")).scheduledDueDate).toBe("2028-04-01");
    expect((await patch("", { title: spring.title, repeat: { unit: "year", month: 5, day: 2 }, editedOn: TODAY })).status).toBe(200);
    expect((await patch("", { title: spring.title, repeat: spring.repeat, editedOn: "2028-05-01" })).status).toBe(200);
    expect((await stored("hose")).scheduledDueDate).toBe("2029-04-01");
    expect((await patch("/undo", { lastDoneDate: null })).status).toBe(200);
    const saved = await stored("hose");
    expect(saved.lastDoneDate ?? null).toBeNull();
    expect(saved.scheduledDueDate).toBe("2029-04-01");
  });

  it("BUB-80: undoing a later completion on an interval schedule leaves the newly chosen time of year as it is", async () => {
    const patch = (path: string, body: object) => request(api).patch("/api/chores/hose" + path).set("Cookie", cookie).send(body);
    expect((await patch("/done", { lastDoneDate: TODAY })).status).toBe(200);
    expect((await patch("", { title: spring.title, repeat: { unit: "days", every: 3 }, editedOn: TODAY })).status).toBe(200);
    expect((await patch("/done", { lastDoneDate: TODAY })).status).toBe(200);
    expect((await patch("", { title: spring.title, repeat: spring.repeat, editedOn: "2028-05-01" })).status).toBe(200);
    expect((await stored("hose")).scheduledDueDate).toBe("2029-04-01");
    expect((await patch("/undo", { lastDoneDate: TODAY })).status).toBe(200);
    expect((await stored("hose")).scheduledDueDate).toBe("2029-04-01");
  });

  it("BUB-88, BUB-89: arrow keys move between the two repeat choices and move focus with them", async () => {
    for (const open of [openAdd, () => openEditor("hose")]) {
      const w = await open();
      const intervalChoice = () => w.get('[data-testid="repeat-kind-interval"]');
      const yearChoice = () => w.get('[data-testid="repeat-kind-year"]');
      await intervalChoice().trigger("click");
      (intervalChoice().element as HTMLElement).focus();
      await intervalChoice().trigger("keydown", { key: "ArrowRight" });
      await settle();
      expect(yearChoice().attributes("aria-checked")).toBe("true");
      expect(document.activeElement).toBe(yearChoice().element);
      await yearChoice().trigger("keydown", { key: "ArrowLeft" });
      await settle();
      expect(intervalChoice().attributes("aria-checked")).toBe("true");
      expect(document.activeElement).toBe(intervalChoice().element);
    }
  });
});
