// @vitest-environment jsdom
// H-350: Tap a bubble to see a chore's details. Pins BUB-42 to BUB-48, BUB-63 and BUB-64.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { scoreItems, type RepeatInterval } from "@bubbles/core";
import { packBubbles } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import { ChoreDetails } from "@bubbles/view";
import App from "./App.vue";

const NOW = new Date("2026-12-30T15:00:00Z");

// The tap/hold split is timed with performance.now(), so tests drive that clock.
let clockMs = 0;
function advance(ms: number) {
  clockMs += ms;
}

function scored() {
  return scoreItems(homeMaintenanceAdapter.toBubbleItems(SEED_CHORES), NOW);
}

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 401, json: () => Promise.resolve(body) } as Response);
}

beforeEach(() => {
  clockMs = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clockMs);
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openApp(): Promise<VueWrapper> {
  const wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

const PRIMARY = { pointerId: 1, button: 0, isPrimary: true };

async function quickTap(wrapper: VueWrapper, selector: string) {
  const el = wrapper.get(selector);
  await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
  advance(120);
  await el.trigger("pointerup", { ...PRIMARY, clientX: 11, clientY: 10 });
  await el.trigger("click", { detail: 1 });
  await flushPromises();
}

function detailsOpen(wrapper: VueWrapper): boolean {
  return wrapper.find('[data-testid="chore-details"]').exists();
}

async function goBack(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="details-back"]').trigger("click");
  await flushPromises();
  await nextTick();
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
    await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
    advance(780);
    await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
    await el.trigger("click", { detail: 1 });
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
    await row.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
    advance(120);
    await row.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
    await row.trigger("click", { detail: 1 });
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
    const repeat = chore.repeat as RepeatInterval;
    const unit = repeat.every === 1 ? repeat.unit.replace(/s$/, "") : repeat.unit;
    if (repeat.every === 1) expect(row).toMatch(new RegExp(`every ${unit}`, "i"));
    else expect(row).toContain(`${repeat.every} ${unit}`);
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

// Review follow-ups for H-350. These add checks to the rules above without retagging them.

function seed(id: string): HomeMaintenanceChore {
  return SEED_CHORES.find((c) => c.id === id)!;
}

function weighted(chore: HomeMaintenanceChore) {
  return scoreItems(homeMaintenanceAdapter.toBubbleItems([chore]), NOW)[0];
}

function bubbleSelector(id: string) {
  return `[data-testid="bubble"][data-id="${id}"]`;
}

function listSelector(id: string) {
  return `[data-testid="list-item"][data-id="${id}"]`;
}

describe("H-350 review follow-ups — notes (BUB-45)", () => {
  it("BUB-45: keeps a numbered list's steps and the plain text that follows them", () => {
    for (const id of ["h-302", "h-304"]) {
      const chore = seed(id);
      const wrapper = mount(ChoreDetails, { props: { item: weighted(chore) } });
      const notes = wrapper.get('[data-testid="details-notes"]');
      const lines = chore.notes.split("\n").map((l) => l.trim());
      const steps = lines.filter((l) => /^\d+\./.test(l));
      const trailing = lines.filter((l) => l && !/^\d+\./.test(l) && !/^Repeats:/i.test(l) && !/^How to:?$/i.test(l));
      expect(trailing.length).toBeGreaterThan(0);
      const ol = notes.find("ol");
      expect(ol.exists()).toBe(true);
      const items = ol.findAll("li");
      expect(items.length).toBe(steps.length);
      steps.forEach((step, i) => expect(items[i].text()).toBe(step.replace(/^\d+\.\s*/, "")));
      for (const line of trailing) expect(notes.text()).toContain(line);
      // The trailing line is not part of the numbered list.
      for (const line of trailing) expect(ol.text()).not.toContain(line);
      wrapper.unmount();
    }
  });

  it("BUB-45: keeps extra information on a leading Repeats line, and hides only a redundant one", () => {
    const extra: Record<string, string> = {
      "h-309": "before the first hard freeze",
      "h-310": "April and November",
      "h-300": "replace batteries yearly",
      "h-303": "spring",
    };
    for (const [id, info] of Object.entries(extra)) {
      const wrapper = mount(ChoreDetails, { props: { item: weighted(seed(id)) } });
      expect(wrapper.get('[data-testid="details-notes"]').text()).toContain(info);
      wrapper.unmount();
    }
    // Furnace filter: "Repeats: every 3 months" only repeats the Repeats row, so the notes omit it.
    const furnace = mount(ChoreDetails, { props: { item: weighted(seed("h-313")) } });
    const notes = furnace.get('[data-testid="details-notes"]');
    expect(notes.text()).not.toMatch(/Repeats:/i);
    expect(notes.text()).not.toMatch(/How to:/i);
    expect(notes.findAll("ol li").length).toBe(3);
    furnace.unmount();
  });

  it("BUB-45: a note whose only line is a Repeats line with extra information is still shown", () => {
    const chore = { ...seed("h-309"), notes: "Repeats: yearly (fall, before the first hard freeze)" };
    const wrapper = mount(ChoreDetails, { props: { item: weighted(chore) } });
    expect(wrapper.get('[data-testid="details-notes"]').text()).toContain("before the first hard freeze");
    wrapper.unmount();
  });

  it("BUB-45: a Repeats line that is not the leading line is kept", () => {
    const chore = { ...seed("h-313"), notes: "How to:\n1. Swap the filter.\nRepeats: only when the light blinks" };
    const wrapper = mount(ChoreDetails, { props: { item: weighted(chore) } });
    expect(wrapper.get('[data-testid="details-notes"]').text()).toContain("Repeats: only when the light blinks");
    wrapper.unmount();
  });

  it("BUB-45: empty notes show no notes section", () => {
    for (const notes of ["", "   \n  "]) {
      const wrapper = mount(ChoreDetails, { props: { item: weighted({ ...seed("h-313"), notes }) } });
      expect(wrapper.find('[data-testid="details-notes"]').exists()).toBe(false);
      expect(wrapper.text()).not.toContain("Notes / how-to");
      wrapper.unmount();
    }
  });

  it("BUB-45: HTML-like notes are shown as literal text", () => {
    const chore = { ...seed("h-313"), notes: 'Use <b>bold</b> tape\n<img src=x onerror="alert(1)">' };
    const wrapper = mount(ChoreDetails, { props: { item: weighted(chore) } });
    const notes = wrapper.get('[data-testid="details-notes"]');
    expect(notes.text()).toContain("Use <b>bold</b> tape");
    expect(notes.text()).toContain('<img src=x onerror="alert(1)">');
    expect(notes.find("b").exists()).toBe(false);
    expect(notes.find("img").exists()).toBe(false);
    wrapper.unmount();
  });

  it("BUB-45: long unbroken notes wrap instead of widening the screen", () => {
    const css = readFileSync(resolve(__dirname, "../../../packages/view/src/ChoreDetails.vue"), "utf8");
    const block = /\.cd-notes\s*\{([^}]*)\}/.exec(css);
    expect(block).toBeTruthy();
    expect(block![1]).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe("H-350 review follow-ups — last done and full screen", () => {
  it("BUB-47: a chore's details show the date it was last done", () => {
    const chore = { ...seed("h-313"), lastDoneDate: "2026-12-01", repeat: { every: 3, unit: "months" as const } };
    const item = weighted(chore);
    expect(item.dueDate).toBe("2027-03-01");
    const wrapper = mount(ChoreDetails, { props: { item } });
    const row = wrapper.get('[data-testid="details-last-done"]').text();
    expect(row).toContain("Last done");
    expect(row).toContain("Dec 1, 2026");
    expect(row).not.toContain("Not done yet");
    expect(wrapper.get('[data-testid="details-next-due"]').text()).toContain("Mar 1, 2027");
    expect(wrapper.text()).not.toContain("has not been marked done yet");
    wrapper.unmount();
  });

  it("BUB-43: the details screen is fixed over the whole viewport", async () => {
    const wrapper = await openApp();
    await quickTap(wrapper, bubbleSelector(firstBubbleId()));
    const details = wrapper.get('[data-testid="chore-details"]');
    expect(details.classes()).toContain("full-screen");
    const css = readFileSync(resolve(__dirname, "../../../packages/view/src/ChoreDetails.vue"), "utf8");
    const block = /\.cd-root\.full-screen\s*\{([^}]*)\}/.exec(css);
    expect(block).toBeTruthy();
    expect(block![1]).toMatch(/position:\s*fixed/);
    expect(block![1]).toMatch(/inset:\s*0/);
    // 100vh is taller than the visible area while mobile browser toolbars show.
    expect(block![1]).not.toMatch(/100vh/);
    wrapper.unmount();
  });
});

describe("H-350 review follow-ups — tap gesture (BUB-42, BUB-63)", () => {
  const targets = [
    { rule: "BUB-42", name: "bubble", selector: () => bubbleSelector(firstBubbleId()) },
    { rule: "BUB-63", name: "list chore", selector: () => listSelector(firstListId()) },
  ];

  for (const t of targets) {
    it(`${t.rule}: a ${t.name} released at 500 ms opens details, at 501 ms does not`, async () => {
      const wrapper = await openApp();
      const sel = t.selector();
      let el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      advance(500);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(true);
      await goBack(wrapper);

      el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      advance(501);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(false);
      wrapper.unmount();
    });

    it(`${t.rule}: moving a ${t.name} press within 12 px still opens details, past 12 px does not`, async () => {
      const wrapper = await openApp();
      const sel = t.selector();
      let el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("pointermove", { ...PRIMARY, clientX: 18, clientY: 16 });
      advance(100);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 18, clientY: 16 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(true);
      await goBack(wrapper);

      // Drag away and back to the start: still not a tap.
      el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("pointermove", { ...PRIMARY, clientX: 70, clientY: 10 });
      await el.trigger("pointermove", { ...PRIMARY, clientX: 10, clientY: 10 });
      advance(100);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(false);

      // Released more than 12 px away without a move event: not a tap.
      el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      advance(100);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 30, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(false);
      wrapper.unmount();
    });

    it(`${t.rule}: a cancelled ${t.name} press does not open details when released`, async () => {
      const wrapper = await openApp();
      const el = wrapper.get(t.selector());
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("pointercancel", { ...PRIMARY });
      advance(100);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(false);
      wrapper.unmount();
    });

    it(`${t.rule}: a right or middle click, or a second finger, on a ${t.name} does not open details`, async () => {
      const wrapper = await openApp();
      const sel = t.selector();
      for (const button of [1, 2]) {
        const el = wrapper.get(sel);
        await el.trigger("pointerdown", { pointerId: 1, button, isPrimary: true, clientX: 10, clientY: 10 });
        advance(80);
        await el.trigger("pointerup", { pointerId: 1, button, isPrimary: true, clientX: 10, clientY: 10 });
        await flushPromises();
        expect(detailsOpen(wrapper)).toBe(false);
      }
      let el = wrapper.get(sel);
      await el.trigger("pointerdown", { pointerId: 1, button: 0, isPrimary: false, clientX: 10, clientY: 10 });
      advance(80);
      await el.trigger("pointerup", { pointerId: 1, button: 0, isPrimary: false, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(false);

      // A second finger lands and lifts during the first finger's press; the first finger's quick tap still counts.
      el = wrapper.get(sel);
      await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("pointerdown", { pointerId: 2, button: 0, isPrimary: false, clientX: 40, clientY: 40 });
      await el.trigger("pointerup", { pointerId: 2, button: 0, isPrimary: false, clientX: 40, clientY: 40 });
      advance(100);
      await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
      await el.trigger("click", { detail: 1 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(true);
      wrapper.unmount();
    });

    it(`${t.rule}: activating a ${t.name} with a click alone, as assistive technology does, opens details`, async () => {
      const wrapper = await openApp();
      const el = wrapper.get(t.selector());
      expect(el.element.tagName).toBe("BUTTON");
      expect(el.attributes("type")).toBe("button");
      await el.trigger("click", { detail: 0 });
      await flushPromises();
      expect(detailsOpen(wrapper)).toBe(true);
      wrapper.unmount();
    });

    it(`${t.rule}: a quick tap on a ${t.name} opens details once, not again from its click`, async () => {
      const wrapper = await openApp();
      await quickTap(wrapper, t.selector());
      expect(detailsOpen(wrapper)).toBe(true);
      await goBack(wrapper);
      expect(detailsOpen(wrapper)).toBe(false);
      wrapper.unmount();
    });
  }

  it("BUB-63: each More chores row is a list item holding a button", async () => {
    const wrapper = await openApp();
    const item = wrapper.get(listSelector(firstListId()));
    expect(item.element.tagName).toBe("BUTTON");
    expect(item.element.parentElement?.tagName).toBe("LI");
    expect(item.element.parentElement?.getAttribute("role")).toBeNull();
    wrapper.unmount();
  });

  it("BUB-42: bubbles do not select text or open the iOS long-press callout", () => {
    const css = readFileSync(resolve(__dirname, "../../../packages/view/src/BubbleView.vue"), "utf8");
    const block = /\.bv-bubble\s*\{([^}]*)\}/.exec(css);
    expect(block).toBeTruthy();
    expect(block![1]).toMatch(/user-select:\s*none/);
    expect(block![1]).toMatch(/-webkit-touch-callout:\s*none/);
  });
});

describe("H-350 review follow-ups — focus and scroll", () => {
  it("BUB-42, BUB-64: focus moves to the details when they open and back to the chore on return", async () => {
    const wrapper = await openApp();
    const id = firstBubbleId();
    const bubble = wrapper.get(bubbleSelector(id)).element as HTMLElement;
    bubble.focus();
    await quickTap(wrapper, bubbleSelector(id));
    await nextTick();
    const details = wrapper.get('[data-testid="chore-details"]');
    expect(details.element.contains(document.activeElement)).toBe(true);
    const labelledBy = details.attributes("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toBe(wrapper.get('[data-testid="details-title"]').text());
    await goBack(wrapper);
    const again = wrapper.get(bubbleSelector(id)).element;
    expect(document.activeElement).toBe(again);
    wrapper.unmount();
  });

  it("BUB-63, BUB-64: returning from a list chore puts focus back on that chore", async () => {
    const wrapper = await openApp();
    const id = firstListId();
    await quickTap(wrapper, listSelector(id));
    await nextTick();
    expect(wrapper.get('[data-testid="chore-details"]').element.contains(document.activeElement)).toBe(true);
    await goBack(wrapper);
    expect(document.activeElement).toBe(wrapper.get(listSelector(id)).element);
    wrapper.unmount();
  });

  it("BUB-64: returning from details restores the main view's scroll position", async () => {
    const wrapper = await openApp();
    let y = 158;
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
    const scrollTo = vi.fn((...args: unknown[]) => {
      const top = typeof args[0] === "object" && args[0] !== null ? (args[0] as ScrollToOptions).top : (args[1] as number);
      if (typeof top === "number") y = top;
    });
    Object.defineProperty(window, "scrollTo", { configurable: true, writable: true, value: scrollTo });
    const id = firstListId();
    await quickTap(wrapper, listSelector(id));
    expect(detailsOpen(wrapper)).toBe(true);
    y = 0; // opening the details puts the page at the top
    await goBack(wrapper);
    expect(scrollTo).toHaveBeenCalled();
    expect(y).toBe(158);
    wrapper.unmount();
  });
});
