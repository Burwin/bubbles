// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createApp, MemoryChoreStore } from "../apps/api/src/app";
import App from "../apps/web/src/App.vue";

const OWNER = "owner@example.com";
const valid = {
  title: "Clean the gutters",
  repeat: { every: 2, unit: "weeks" },
  firstDueDate: "2027-03-15",
  lastDoneDate: null,
  notes: "",
};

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
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function put(body: unknown, id = "new-chore") {
  return request(app).put("/api/chores/" + id).set("Cookie", cookie).send(body as object);
}

describe("H-348 — chore API validation", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["February 30", "2027-02-30"],
    ["non-leap day", "2027-02-29"],
    ["century non-leap day", "2100-02-29"],
    ["31-day mismatch", "2027-04-31"],
    ["month 13", "2027-13-01"],
    ["month 0", "2027-00-10"],
    ["day 0", "2027-01-00"],
    ["day 32", "2027-01-32"],
    ["extra time", "2027-01-01T00:00:00Z"],
    ["not a string", 20270101],
  ])("BUB-17: the API rejects a first due date that is %s", async (_name, firstDueDate) => {
    const res = await put({ ...valid, firstDueDate });
    expect(res.status).toBe(400);
    expect(await store.list()).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
    ["a string", "2"],
  ])("BUB-15: the API rejects a repeat interval that is %s", async (_name, every) => {
    const res = await put({ ...valid, repeat: { every, unit: "days" } });
    expect(res.status).toBe(400);
    expect(await store.list()).toEqual([]);
  });

  it("BUB-15: the API rejects a missing or unknown repeat", async () => {
    for (const repeat of [undefined, null, { every: 1, unit: "years" }]) {
      expect((await put({ ...valid, repeat })).status).toBe(400);
    }
    expect(await store.list()).toEqual([]);
  });

  it("an invalid update does not overwrite an existing chore", async () => {
    expect((await put(valid)).status).toBe(200);
    expect((await put({ ...valid, firstDueDate: "2027-02-30" })).status).toBe(400);
    expect((await put({ ...valid, repeat: { every: 0, unit: "days" } })).status).toBe(400);
    expect(await store.list()).toEqual([{ ...valid, id: "new-chore" }]);
  });

  it.each([
    ["2028-02-29", "days"],
    ["2000-02-29", "weeks"],
    ["0004-02-29", "months"],
    ["0005-01-01", "days"],
    ["2027-12-31", "months"],
  ])("the API saves the real date %s and a positive whole-number interval in %s", async (firstDueDate, unit) => {
    const body = { ...valid, firstDueDate, repeat: { every: 1, unit } };
    const res = await put(body);
    expect(res.status).toBe(200);
    expect(res.body.chore).toEqual({ ...body, id: "new-chore" });
    expect(await store.list()).toEqual([{ ...body, id: "new-chore" }]);
  });

  it("BUB-4: a chore added through the form passes the real API and is loaded again", async () => {
    const statuses: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toLowerCase();
      let req: request.Test;
      if (method === "put") req = request(app).put(url);
      else req = request(app).get(url);
      req.set("Cookie", cookie);
      if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
      const res = await req;
      statuses.push(res.status);
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    }));

    const settle = async () => {
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 10));
        await flushPromises();
      }
    };

    wrapper = mount(App, { attachTo: document.body });
    await settle();
    await wrapper.find('[data-testid="add-chore-button"]').trigger("click");
    await wrapper.find('[data-testid="chore-title"]').setValue("  Clean the gutters  ");
    await wrapper.find('[data-testid="repeat-every"]').setValue("2");
    await wrapper.find('[data-testid="repeat-unit-weeks"]').trigger("click");
    await wrapper.find('[data-testid="first-due"]').setValue("2028-02-29");
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await settle();

    expect(statuses.every((s) => s === 200)).toBe(true);
    const chores = await store.list();
    expect(chores).toEqual([
      { ...valid, id: expect.any(String), firstDueDate: "2028-02-29" },
    ]);
    expect(wrapper.find('[data-testid="main-screen"]').text()).toContain("Clean the gutters");
    wrapper.unmount();

    wrapper = mount(App, { attachTo: document.body });
    await settle();
    expect(wrapper.find('[data-testid="main-screen"]').text()).toContain("Clean the gutters");
  });
});
