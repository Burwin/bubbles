// @vitest-environment jsdom
// H-350: Tap a bubble to see a chore's details. Pins BUB-42 to BUB-48, BUB-63 and BUB-64.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { scoreItems } from "@bubbles/core";
import { packBubbles } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES } from "@bubbles/adapter-home-maintenance";
import App from "./App.vue";

const NOW = new Date("2026-12-30T15:00:00Z");

function scored() {
  return scoreItems(homeMaintenanceAdapter.toBubbleItems(SEED_CHORES), NOW);
}

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 401, json: () => Promise.resolve(body) } as Response);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/auth/me")) {
        return jsonResponse({ authenticated: true, email: "owner@example.com", googleClientId: "", allowDevAuth: false });
      }
      if (url.endsWith("/api/chores")) {
        return jsonResponse({ chores: SEED_CHORES });
      }
      return jsonResponse({}, false);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openApp(): Promise<VueWrapper> {
  const wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

async function quickTap(wrapper: VueWrapper, selector: string) {
  const el = wrapper.get(selector);
  await el.trigger("pointerdown", { clientX: 10, clientY: 10 });
  vi.setSystemTime(new Date(NOW.getTime() + 120));
  await el.trigger("pointerup", { clientX: 11, clientY: 10 });
  await el.trigger("click");
  await flushPromises();
}

function firstBubbleId(): string {
  return packBubbles(scored(), { width: 375, height: 540 }).bubbles[0].item.id;
}

function firstListId(): string {
  return packBubbles(scored(), { width: 375, height: 540 }).listItems[0].id;
}

describe("H-350 — tap a bubble to see a chore's details", () => {
  it("BUB-42: tapping a bubble opens that chore's details", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = scored().find((c) => c.id === id)!;
    expect(wrapper.find('[data-testid="chore-details"]').exists()).toBe(false);
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    const details = wrapper.get('[data-testid="chore-details"]');
    expect(details.attributes("data-id")).toBe(id);
    expect(details.text()).toContain(chore.title);
    wrapper.unmount();
  });

  it("BUB-42: a quick tap opens details, while a longer press does not (leaves room for hold-to-pop)", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    // A quick tap opens the details...
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    expect(wrapper.find('[data-testid="chore-details"]').exists()).toBe(true);
    const back = wrapper.get('[data-testid="chore-details"]').findAll("button").find((b) => b.text().includes("All bubbles"));
    await back!.trigger("click");
    await flushPromises();
    // ...while a longer press does not.
    const el = wrapper.get(`[data-testid="bubble"][data-id="${id}"]`);
    await el.trigger("pointerdown", { clientX: 10, clientY: 10 });
    vi.setSystemTime(new Date(NOW.getTime() + 900));
    await el.trigger("pointerup", { clientX: 10, clientY: 10 });
    await el.trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="chore-details"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("BUB-63: tapping a chore in the More chores list opens that chore's details", async () => {
    const wrapper = await openApp();
    const id = firstListId();
    const chore = scored().find((c) => c.id === id)!;
    const rows = wrapper.findAll('[data-testid="list-item"]');
    const index = packBubbles(scored(), { width: 375, height: 540 }).listItems.findIndex((c) => c.id === id);
    const row = rows[index];
    await row.trigger("pointerdown", { clientX: 10, clientY: 10 });
    vi.setSystemTime(new Date(NOW.getTime() + 120));
    await row.trigger("pointerup", { clientX: 10, clientY: 10 });
    await row.trigger("click");
    await flushPromises();
    const details = wrapper.get('[data-testid="chore-details"]');
    expect(details.attributes("data-id")).toBe(id);
    expect(details.text()).toContain(chore.title);
    wrapper.unmount();
  });

  it("BUB-43, BUB-64: a chore's details open as a full screen, and All bubbles goes back", async () => {
    const wrapper = await openApp();
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${firstBubbleId()}"]`);
    const details = wrapper.get('[data-testid="chore-details"]');
    expect(details.classes()).toContain("full-screen");
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(false);
    const back = details.findAll("button").find((b) => b.text().includes("All bubbles"));
    expect(back).toBeTruthy();
    await back!.trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="chore-details"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it("BUB-44: a chore's details show its title", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = scored().find((c) => c.id === id)!;
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    expect(wrapper.get('[data-testid="details-title"]').text()).toBe(chore.title);
    wrapper.unmount();
  });

  it("BUB-45: a chore's details show its notes", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = SEED_CHORES.find((c) => c.id === id)!;
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    const notes = wrapper.get('[data-testid="details-notes"]').text();
    const steps = chore.notes
      .split("\n")
      .filter((line) => /^\d+\./.test(line.trim()))
      .map((line) => line.replace(/^\d+\.\s*/, "").trim());
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(notes).toContain(step);
    wrapper.unmount();
  });

  it("BUB-46: a chore's details show how often it repeats", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = SEED_CHORES.find((c) => c.id === id)!;
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    const row = wrapper.get('[data-testid="details-repeats"]').text();
    expect(row).toContain("Repeats");
    const unit = chore.repeat.every === 1 ? chore.repeat.unit.replace(/s$/, "") : chore.repeat.unit;
    if (chore.repeat.every === 1) expect(row).toMatch(new RegExp(`every ${unit}`, "i"));
    else expect(row).toContain(`${chore.repeat.every} ${unit}`);
    wrapper.unmount();
  });

  it("BUB-47: a chore's details show when it was last done", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = SEED_CHORES.find((c) => c.id === id)!;
    expect(chore.lastDoneDate).toBeNull();
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    const row = wrapper.get('[data-testid="details-last-done"]').text();
    expect(row).toContain("Last done");
    expect(row).toContain("Not done yet");
    wrapper.unmount();
  });

  it("BUB-48: a chore's details show when it is next due", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const chore = scored().find((c) => c.id === id)!;
    await quickTap(wrapper, `[data-testid="bubble"][data-id="${id}"]`);
    const row = wrapper.get('[data-testid="details-next-due"]').text();
    expect(row).toContain("Next due");
    const due = new Date(`${chore.dueDate}T00:00:00Z`);
    const label = due.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    expect(row).toContain(label);
    wrapper.unmount();
  });
});
