// @vitest-environment jsdom
// H-348: Add a chore. Pins BUB-12, BUB-13, BUB-15, BUB-16, BUB-17,
// and the rules that also apply to a new chore: BUB-4, BUB-14, BUB-30, BUB-101.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { homeMaintenanceAdapter, SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import { intervalSharePassed, scoreItems } from "@bubbles/core";
import App from "./App.vue";

type Saved = { id: string; body: any };

/** Fake server: in-memory chores behind the same endpoints the app calls. */
function fakeServer(initial: HomeMaintenanceChore[] = SEED_CHORES) {
  const chores = new Map<string, any>(initial.map((c) => [c.id, structuredClone(c)]));
  const saves: Saved[] = [];
  const fetchMock = vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url === "/api/auth/me") {
      return json(200, { authenticated: true, email: "owner@example.com", allowDevAuth: false, googleClientId: "" });
    }
    if (url === "/api/chores" && method === "GET") {
      return json(200, { chores: Array.from(chores.values()) });
    }
    const m = /^\/api\/chores\/([^/?]+)$/.exec(url);
    if (m && (method === "PUT" || method === "POST")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const id = decodeURIComponent(m[1]);
      saves.push({ id, body });
      const chore = { ...body, id };
      chores.set(id, chore);
      return json(200, { chore });
    }
    if (url === "/api/chores" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const id = body.id ?? `new-${chores.size + 1}`;
      saves.push({ id, body });
      const chore = { ...body, id };
      chores.set(id, chore);
      return json(200, { chore });
    }
    return json(404, { error: "not found" });
  });
  return { chores, saves, fetchMock };
}

let server: ReturnType<typeof fakeServer>;

async function openApp(): Promise<VueWrapper> {
  const wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

async function openAddForm(wrapper: VueWrapper) {
  const plus = wrapper.find('[data-testid="add-chore-button"]');
  expect(plus.exists(), "main view has a + to add a chore").toBe(true);
  await plus.trigger("click");
  await flushPromises();
  return wrapper.find('[data-testid="add-chore-form"]');
}

async function fillForm(
  wrapper: VueWrapper,
  opts: { title: string; every: number; unit: "days" | "weeks" | "months"; firstDue: string }
) {
  await wrapper.find('[data-testid="chore-title"]').setValue(opts.title);
  await wrapper.find('[data-testid="repeat-every"]').setValue(String(opts.every));
  await wrapper.find(`[data-testid="repeat-unit-${opts.unit}"]`).trigger("click");
  await wrapper.find('[data-testid="first-due"]').setValue(opts.firstDue);
  await flushPromises();
}

beforeEach(() => {
  server = fakeServer();
  vi.stubGlobal("fetch", server.fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("H-348 — Add a chore", () => {
  it("BUB-12: the owner can add a chore from the main view", async () => {
    const wrapper = await openApp();
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    const plus = wrapper.find('[data-testid="add-chore-button"]');
    expect(plus.exists()).toBe(true);
    expect(wrapper.find('[data-testid="main-screen"]').element.contains(plus.element)).toBe(true);
  });

  it("BUB-13: adding a chore opens a full-screen form", async () => {
    const wrapper = await openApp();
    const form = await openAddForm(wrapper);
    expect(form.exists()).toBe(true);
    expect(form.text()).toContain("Add a chore");
    // Full screen: the main view is no longer shown behind the form.
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(false);
    expect(form.classes()).toContain("fullscreen-form");
  });

  it("BUB-14: a new chore is saved with the title the owner typed", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    expect(wrapper.find('[data-testid="chore-title"]').exists()).toBe(true);
    await fillForm(wrapper, { title: "Replace refrigerator water filter", every: 6, unit: "months", firstDue: "2027-03-15" });
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    expect(server.saves).toHaveLength(1);
    expect(server.saves[0].body.title).toBe("Replace refrigerator water filter");
  });

  it("BUB-15: the owner can set a chore to repeat every chosen number of days, weeks, or months", async () => {
    for (const [every, unit] of [[10, "days"], [2, "weeks"], [6, "months"]] as const) {
      server = fakeServer();
      vi.stubGlobal("fetch", server.fetchMock);
      const wrapper = await openApp();
      await openAddForm(wrapper);
      for (const u of ["days", "weeks", "months"]) {
        expect(wrapper.find(`[data-testid="repeat-unit-${u}"]`).exists(), `unit choice ${u}`).toBe(true);
      }
      await fillForm(wrapper, { title: `Repeat ${unit}`, every, unit, firstDue: "2027-03-15" });
      await wrapper.find('[data-testid="save-chore"]').trigger("click");
      await flushPromises();
      expect(server.saves).toHaveLength(1);
      expect(server.saves[0].body.repeat).toEqual({ every, unit });
      wrapper.unmount();
    }
  });

  it("BUB-15: the stepper raises and lowers the repeat number", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    const input = wrapper.find('[data-testid="repeat-every"]');
    await input.setValue("6");
    await wrapper.find('[data-testid="repeat-plus"]').trigger("click");
    expect((wrapper.find('[data-testid="repeat-every"]').element as HTMLInputElement).value).toBe("7");
    await wrapper.find('[data-testid="repeat-minus"]').trigger("click");
    await wrapper.find('[data-testid="repeat-minus"]').trigger("click");
    expect((wrapper.find('[data-testid="repeat-every"]').element as HTMLInputElement).value).toBe("5");
  });

  it("BUB-16: when adding a chore, the form asks when the chore should first be due", async () => {
    const wrapper = await openApp();
    const form = await openAddForm(wrapper);
    const due = wrapper.find('[data-testid="first-due"]');
    expect(due.exists()).toBe(true);
    expect(form.text()).toMatch(/First due/);
  });

  it("BUB-17: a new chore is first due on the date the owner chose", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    await fillForm(wrapper, { title: "Replace refrigerator water filter", every: 6, unit: "months", firstDue: "2027-03-15" });
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    expect(server.saves[0].body.firstDueDate).toBe("2027-03-15");
    const saved = Array.from(server.chores.values()).find((c) => c.title === "Replace refrigerator water filter");
    expect(saved.lastDoneDate ?? null).toBeNull();
    const scored = scoreItems(homeMaintenanceAdapter.toBubbleItems([saved]), "2027-01-01");
    expect(scored[0].dueDate).toBe("2027-03-15");
  });

  it("BUB-4: a new chore is saved on the server and is still there after the app is reopened", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    await fillForm(wrapper, { title: "Replace refrigerator water filter", every: 6, unit: "months", firstDue: "2027-03-15" });
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    await flushPromises();
    // Saving went to the server, and the app returns to the main view showing the new chore.
    expect(server.saves).toHaveLength(1);
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("Replace refrigerator water filter");
    wrapper.unmount();

    const reopened = await openApp();
    expect(reopened.text()).toContain("Replace refrigerator water filter");
  });

  it("BUB-30: a new chore with no chosen importance has normal importance", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    await fillForm(wrapper, { title: "Replace refrigerator water filter", every: 6, unit: "months", firstDue: "2027-03-15" });
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    const saved = Array.from(server.chores.values()).find((c) => c.title === "Replace refrigerator water filter");
    expect(saved).toBeDefined();
    expect(saved.importance).toBeUndefined();
    // Normal importance weighs 100% on the due date (BUB-27).
    const [scored] = scoreItems(homeMaintenanceAdapter.toBubbleItems([saved]), "2027-03-15");
    expect(scored.weight).toBeCloseTo(1, 6);
  });

  it("BUB-101: until a new chore is first done, the share of its interval passed is the share of time in the one full interval ending on its first due date", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    // Every 6 months, first due March 15, 2027: the first cycle starts September 15, 2026.
    await fillForm(wrapper, { title: "Replace refrigerator water filter", every: 6, unit: "months", firstDue: "2027-03-15" });
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    const saved = Array.from(server.chores.values()).find((c) => c.title === "Replace refrigerator water filter");
    const weightOn = (day: string) => scoreItems(homeMaintenanceAdapter.toBubbleItems([saved]), day)[0].weight;
    const items = homeMaintenanceAdapter.toBubbleItems([saved]);
    expect(intervalSharePassed(items[0], "2026-09-15")).toBeCloseTo(0, 6);
    expect(weightOn("2026-09-15")).toBeCloseTo(0.03125, 6);
    // December 15, 2026 is halfway through Sep 15 -> Mar 15 (91 of 181 days).
    expect(intervalSharePassed(items[0], "2026-12-15")).toBeCloseTo(91 / 181, 6);
    expect(weightOn("2026-12-15")).toBeCloseTo(2 ** (5 * (91 / 181 - 1)), 6);
    expect(weightOn("2027-03-15")).toBeCloseTo(1, 6);
  });

  it("Cancel returns to the main view without saving the chore", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    await fillForm(wrapper, { title: "Should not be saved", every: 3, unit: "weeks", firstDue: "2027-02-01" });
    await wrapper.find('[data-testid="cancel-add"]').trigger("click");
    await flushPromises();
    expect(server.saves).toHaveLength(0);
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Should not be saved");
  });

  it("a chore without a title or a first due date is not saved", async () => {
    const wrapper = await openApp();
    await openAddForm(wrapper);
    await wrapper.find('[data-testid="first-due"]').setValue("2027-03-15");
    await wrapper.find('[data-testid="save-chore"]').trigger("click");
    await flushPromises();
    expect(server.saves).toHaveLength(0);
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(true);
  });
});
