// @vitest-environment jsdom
// 10 years: 3,650 days (10 × 365), 521 full weeks (3,647 days), or 120 months.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";
import AddChoreForm, { type NewChore } from "../apps/web/src/AddChoreForm.vue";

const OWNER = "owner@example.com";
let store: MemoryChoreStore;
let app: ReturnType<typeof createApp>;
let cookie: string[];
let wrapper: VueWrapper | undefined;

beforeEach(async () => {
  store = new MemoryChoreStore([]);
  app = createApp({
    ownerEmail: OWNER,
    sessionSecret: "test-secret",
    store,
    verifier: { verifyIdToken: async () => ({ email: OWNER, email_verified: true }) },
  });
  const login = await request(app).post("/api/auth/google").send({ idToken: "owner" });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  document.body.innerHTML = "";
});

type Unit = "days" | "weeks" | "months";

async function openForm(opts: { title?: string; every?: number; unit?: Unit } = {}) {
  wrapper = mount(AddChoreForm, { attachTo: document.body });
  await wrapper.find('[data-testid="chore-title"]').setValue(opts.title ?? "Clean the gutters");
  await wrapper.find('[data-testid="repeat-every"]').setValue(String(opts.every ?? 1));
  await wrapper.find('[data-testid="repeat-unit-' + (opts.unit ?? "months") + '"]').trigger("click");
  await wrapper.find('[data-testid="first-due"]').setValue("2027-03-15");
  return wrapper;
}

async function submit(w: VueWrapper): Promise<NewChore[]> {
  await w.find("form").trigger("submit");
  return ((w.emitted("save") ?? []) as [NewChore][]).map((e) => e[0]);
}

function put(title: string, every: number, unit: Unit, id = "new-chore") {
  return request(app)
    .put("/api/chores/" + id)
    .set("Cookie", cookie)
    .send({ title, repeat: { every, unit }, firstDueDate: "2027-03-15", lastDoneDate: null, notes: "" });
}

const accepted: [number, Unit][] = [
  [3650, "days"],
  [521, "weeks"],
  [120, "months"],
];
const rejected: [number, Unit][] = [
  [3651, "days"],
  [522, "weeks"],
  [121, "months"],
  [999999999, "days"],
];

describe("chore limits in the form", () => {
  it.each(accepted)("BUB-65: the form accepts a repeat every %i %s, up to 10 years", async (every, unit) => {
    const w = await openForm({ every, unit });
    expect(await submit(w)).toEqual([
      { title: "Clean the gutters", repeat: { every, unit }, firstDueDate: "2027-03-15" },
    ]);
    expect(w.find('[role="alert"]').exists()).toBe(false);
  });

  it.each(rejected)("BUB-65: the form rejects a repeat every %i %s, over 10 years", async (every, unit) => {
    const w = await openForm({ every, unit });
    expect(await submit(w)).toEqual([]);
    expect(w.find('[role="alert"]').text()).toMatch(/at most every 10 years/i);
  });

  it("BUB-65: the form checks the limit again when the repeat unit changes", async () => {
    const w = await openForm({ every: 121, unit: "days" });
    await w.find('[data-testid="repeat-unit-months"]').trigger("click");
    expect(await submit(w)).toEqual([]);
    expect(w.find('[role="alert"]').text()).toMatch(/at most every 10 years/i);
  });

  it.each([
    ["letters", "a"],
    ["emoji", "😀"],
  ])("BUB-66: the form accepts a title of 100 characters (%s)", async (_name, ch) => {
    const title = ch.repeat(100);
    const w = await openForm({ title });
    expect((await submit(w)).map((c) => c.title)).toEqual([title]);
  });

  it.each([
    ["letters", "a"],
    ["emoji", "😀"],
  ])("BUB-66: the form rejects a title of 101 characters (%s)", async (_name, ch) => {
    const title = ch.repeat(101);
    const w = await openForm({ title });
    expect(await submit(w)).toEqual([]);
    expect(w.find('[role="alert"]').text()).toMatch(/100 characters/i);
    expect((w.find('[data-testid="chore-title"]').element as HTMLInputElement).value).toBe(title);
  });
});

describe("chore limits on the server", () => {
  it.each(accepted)("BUB-65: the server accepts a repeat every %i %s, up to 10 years", async (every, unit) => {
    const res = await put("Clean the gutters", every, unit);
    expect(res.status).toBe(200);
    expect((await store.list())[0].repeat).toEqual({ every, unit });
  });

  it.each(rejected)("BUB-65: the server rejects a repeat every %i %s, over 10 years", async (every, unit) => {
    const res = await put("Clean the gutters", every, unit);
    expect(res.status).toBe(400);
    expect(await store.list()).toEqual([]);
  });

  it.each([
    ["letters", "a"],
    ["emoji", "😀"],
  ])("BUB-66: the server accepts a title of 100 characters (%s)", async (_name, ch) => {
    const title = ch.repeat(100);
    const res = await put(title, 1, "months");
    expect(res.status).toBe(200);
    expect((await store.list())[0].title).toBe(title);
  });

  it.each([
    ["letters", "a"],
    ["emoji", "😀"],
  ])("BUB-66: the server rejects a title of 101 characters (%s)", async (_name, ch) => {
    const res = await put(ch.repeat(101), 1, "months");
    expect(res.status).toBe(400);
    expect(await store.list()).toEqual([]);
  });

  it("BUB-65, BUB-66: an update over either limit leaves the saved chore unchanged", async () => {
    expect((await put("Clean the gutters", 1, "months")).status).toBe(200);
    const before = await store.list();
    expect((await put("Clean the gutters", 121, "months")).status).toBe(400);
    expect((await put("a".repeat(101), 1, "months")).status).toBe(400);
    expect(await store.list()).toEqual(before);
  });
});
