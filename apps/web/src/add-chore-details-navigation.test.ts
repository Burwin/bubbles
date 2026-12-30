// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import App from "./App.vue";

type Screen = "main-screen" | "chore-details" | "add-chore-form";
let wrapper: VueWrapper | undefined;
let chores: Map<string, HomeMaintenanceChore>;

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  chores = new Map(SEED_CHORES.map((c) => [c.id, structuredClone(c)]));
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/auth/me") {
      return json({ authenticated: true, email: "owner@example.com", allowDevAuth: false, googleClientId: "" });
    }
    if (url === "/api/chores" && (init?.method ?? "GET") === "GET") {
      return json({ chores: [...chores.values()] });
    }
    const match = /^\/api\/chores\/([^/]+)$/.exec(url);
    if (match && init?.method === "PUT") {
      const id = decodeURIComponent(match[1]);
      const chore = { ...JSON.parse(String(init.body)), id } as HomeMaintenanceChore;
      chores.set(id, chore);
      return json({ chore });
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
  }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function settle() {
  await flushPromises();
  await flushPromises();
}

async function openApp() {
  wrapper = mount(App, { attachTo: document.body });
  await settle();
  return wrapper;
}

// Exactly one of the three screens is shown at a time.
function expectOnly(w: VueWrapper, screen: Screen) {
  for (const s of ["main-screen", "chore-details", "add-chore-form"] as const) {
    expect(w.find('[data-testid="' + s + '"]').exists(), s).toBe(screen === s);
  }
  const add = w.find('[data-testid="add-chore-button"]').exists();
  expect(add, "add button is only on the main view").toBe(screen === "main-screen");
}

describe("moving between bubbles, details, and adding a chore", () => {
  it.each([
    ["bubble", "cancel"],
    ["bubble", "save"],
    ["list-item", "cancel"],
    ["list-item", "save"],
  ] as const)("opens a chore from %s, returns, then opens add a chore and chooses %s", async (origin, action) => {
    const w = await openApp();
    expectOnly(w, "main-screen");

    const chore = w.findAll('[data-testid="' + origin + '"]')[0];
    const id = chore.attributes("data-id")!;
    await chore.trigger("pointerdown", { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 });
    await chore.trigger("pointerup", { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 });
    await chore.trigger("click", { detail: 1 });
    await settle();
    expectOnly(w, "chore-details");
    expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe(id);

    await w.get('[data-testid="details-back"]').trigger("click");
    await settle();
    expectOnly(w, "main-screen");

    await w.get('[data-testid="add-chore-button"]').trigger("click");
    await settle();
    expectOnly(w, "add-chore-form");
    expect(w.get('[data-testid="add-chore-form"]').element.contains(document.activeElement)).toBe(true);

    await w.get('[data-testid="chore-title"]').setValue("Check the attic window");
    await w.get('[data-testid="repeat-unit-weeks"]').trigger("click");
    await w.get('[data-testid="first-due"]').setValue("2026-01-01");

    if (action === "cancel") {
      await w.get('[data-testid="cancel-add"]').trigger("click");
    } else {
      await w.get('[data-testid="add-chore-form"] form').trigger("submit");
    }
    await settle();
    expectOnly(w, "main-screen");
    expect(document.activeElement).toBe(w.get('[data-testid="add-chore-button"]').element);

    const added = [...chores.values()].find((c) => c.title === "Check the attic window");
    if (action === "cancel") {
      expect(added).toBeUndefined();
      expect(chores.size).toBe(SEED_CHORES.length);
    } else {
      expect(added).toBeDefined();
      expect(chores.size).toBe(SEED_CHORES.length + 1);
      const selector = '[data-id="' + added!.id + '"]';
      const rendered = w.get(selector);
      await rendered.trigger("pointerdown", { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 });
      await rendered.trigger("pointerup", { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 });
      await rendered.trigger("click", { detail: 1 });
      await settle();
      expectOnly(w, "chore-details");
      expect(w.get('[data-testid="details-title"]').text()).toBe("Check the attic window");
      expect(w.get('[data-testid="details-repeats"]').text()).toContain("week");
      expect(w.get('[data-testid="details-last-done"]').text()).toContain("Not done yet");

      await w.get('[data-testid="details-back"]').trigger("click");
      await settle();
      expectOnly(w, "main-screen");
      expect(document.activeElement).toBe(w.get(selector).element);
    }

    // Opening another form starts with an empty draft.
    await w.get('[data-testid="add-chore-button"]').trigger("click");
    await settle();
    expectOnly(w, "add-chore-form");
    expect((w.get('[data-testid="chore-title"]').element as HTMLInputElement).value).toBe("");
  });
});
