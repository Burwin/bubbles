// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import App from "./App.vue";
import AddChoreForm, { type NewChore } from "./AddChoreForm.vue";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let stored: Map<string, any>;
let puts: string[];
let intercept: null | ((url: string, method: string, init?: RequestInit) => Promise<Response | void>);
let wrappers: VueWrapper[];

async function baseFetch(input: any, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = (init?.method ?? "GET").toUpperCase();
  if (url === "/api/auth/me") {
    return json(200, { authenticated: true, email: "owner@example.com", allowDevAuth: false, googleClientId: "" });
  }
  if (url === "/api/chores" && method === "GET") return json(200, { chores: [...stored.values()] });
  const m = /^\/api\/chores\/([^/?]+)$/.exec(url);
  if (m && method === "PUT") {
    const id = decodeURIComponent(m[1]);
    puts.push(id);
    const chore = { ...JSON.parse(String(init?.body)), id };
    stored.set(id, chore);
    return json(200, { chore });
  }
  return json(404, { error: "not found" });
}

beforeEach(() => {
  stored = new Map();
  puts = [];
  intercept = null;
  wrappers = [];
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const custom = intercept ? await intercept(String(input), (init?.method ?? "GET").toUpperCase(), init) : undefined;
    return custom ?? baseFetch(input, init);
  }));
});

afterEach(() => {
  for (const w of wrappers) w.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

async function settle() {
  await flushPromises();
  await flushPromises();
}

async function openForm() {
  const wrapper = mount(App, { attachTo: document.body });
  wrappers.push(wrapper);
  await settle();
  await openAnother(wrapper);
  return wrapper;
}

async function openAnother(wrapper: VueWrapper) {
  const plus = wrapper.find('[data-testid="add-chore-button"]');
  (plus.element as HTMLElement).focus();
  await plus.trigger("click");
  await settle();
}

async function fill(wrapper: VueWrapper, title = "Clean the gutters") {
  await wrapper.find('[data-testid="chore-title"]').setValue(title);
  await wrapper.find('[data-testid="repeat-every"]').setValue("2");
  await wrapper.find('[data-testid="repeat-unit-weeks"]').trigger("click");
  await wrapper.find('[data-testid="first-due"]').setValue("2027-03-15");
}

async function save(wrapper: VueWrapper) {
  await wrapper.find('[data-testid="add-chore-form"] form').trigger("submit");
  await settle();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe("H-348 — saving a chore once", () => {
  it.each(["network", "server error", "expired session"])(
    "a saved chore is not duplicated when the following refresh fails: %s",
    async (failure) => {
      const wrapper = await openForm();
      await fill(wrapper);
      intercept = async (url, method) => {
        if (url === "/api/chores" && method === "GET") {
          if (failure === "network") throw new TypeError("Failed to fetch");
          return json(failure === "expired session" ? 401 : 500, { error: "refresh failed" });
        }
      };
      await save(wrapper);
      expect(stored.size).toBe(1);
      // A successful save should show the chore without reporting that saving failed.
      expect(wrapper.text()).not.toContain("The chore could not be saved");
      expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
      expect(wrapper.text()).toContain("Clean the gutters");
      expect(puts).toHaveLength(1);
    }
  );

  it("retrying after the save response is lost reuses the same chore ID", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    let lose = true;
    intercept = async (url, method, init) => {
      if (method === "PUT" && lose) {
        lose = false;
        await baseFetch(url, init);
        throw new TypeError("Failed to fetch");
      }
    };
    await save(wrapper);
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("The chore could not be saved");
    await save(wrapper);
    expect(puts).toHaveLength(2);
    expect(puts[1]).toBe(puts[0]);
    expect(stored.size).toBe(1);
    expect(wrapper.find('[data-testid="main-screen"]').text()).toContain("Clean the gutters");
  });

  it("retrying after the server refuses a save reuses the same chore ID", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    const ids: string[] = [];
    intercept = async (url, method) => {
      if (method === "PUT") {
        ids.push(url);
        if (ids.length === 1) return json(500, { error: "failed" });
      }
      return undefined;
    };
    await save(wrapper);
    await save(wrapper);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    expect(stored.size).toBe(1);
  });

  it("a newly opened form creates a separate chore even with the same title", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    await save(wrapper);
    await openAnother(wrapper);
    await fill(wrapper);
    await save(wrapper);
    expect(stored.size).toBe(2);
    expect(new Set(puts).size).toBe(2);
  });

  it("the main view shows the chore returned by the server", async () => {
    const wrapper = await openForm();
    await fill(wrapper, "  Clean the gutters  ");
    intercept = async (url, method, init) => {
      if (method === "PUT") {
        const id = decodeURIComponent(url.split("/").pop()!);
        const chore = { ...JSON.parse(String(init?.body)), title: "Chore returned by server", id };
        stored.set(id, chore);
        return json(200, { chore });
      }
      if (url === "/api/chores" && method === "GET") throw new TypeError("Failed to fetch");
    };
    await save(wrapper);
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    const main = wrapper.find('[data-testid="main-screen"]');
    expect(main.text()).toContain("Chore returned by server");
    expect(main.text()).not.toContain("Clean the gutters");
  });

  it("an expired session while saving shows the sign-in screen", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    intercept = async (_url, method) => method === "PUT" ? json(401, { error: "Sign in with Google to access bubbles." }) : undefined;
    await save(wrapper);
    expect(wrapper.find('[data-testid="signin-screen"]').exists()).toBe(true);
    expect(stored.size).toBe(0);
  });
});

describe("H-348 — canceling during a save", () => {
  it("Cancel is disabled while saving and enabled again if saving fails", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    const pending = deferred<Response>();
    intercept = async (_url, method) => method === "PUT" ? pending.promise : undefined;
    await save(wrapper);
    const cancel = wrapper.find('[data-testid="cancel-add"]');
    expect((cancel.element as HTMLButtonElement).disabled).toBe(true);
    await cancel.trigger("click");
    wrapper.findComponent(AddChoreForm).vm.$emit("cancel");
    await settle();
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(true);
    pending.resolve(json(500, { error: "failed" }));
    await settle();
    expect((wrapper.find('[data-testid="cancel-add"]').element as HTMLButtonElement).disabled).toBe(false);
    await wrapper.find('[data-testid="cancel-add"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
  });

  it.each(["success", "failure"])("a finished save (%s) leaves a newly opened form and its draft alone", async (outcome) => {
    const wrapper = await openForm();
    await fill(wrapper, "First chore");
    const first = deferred<Response>();
    const requests: { url: string; init?: RequestInit }[] = [];
    intercept = async (url, method, init) => {
      if (method !== "PUT") return;
      requests.push({ url, init });
      if (requests.length === 1) return first.promise;
    };
    await save(wrapper);

    // Simulate the first form being replaced while its request is still pending.
    const state = (wrapper.vm as any).$.setupState;
    state.addingChore = false;
    await settle();
    await openAnother(wrapper);
    await fill(wrapper, "Second draft");

    if (outcome === "success") {
      first.resolve(await baseFetch(requests[0].url, requests[0].init));
    } else {
      first.resolve(json(500, { error: "failed" }));
    }
    await settle();

    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(true);
    expect((wrapper.find('[data-testid="chore-title"]').element as HTMLInputElement).value).toBe("Second draft");
    expect(wrapper.text()).not.toContain("The chore could not be saved");
    expect((wrapper.find('[data-testid="save-chore"]').element as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("H-348 — form validation", () => {
  async function standalone() {
    const wrapper = mount(AddChoreForm, { attachTo: document.body });
    wrappers.push(wrapper);
    await fill(wrapper);
    return wrapper;
  }

  function saved(wrapper: VueWrapper): NewChore[] {
    return ((wrapper.emitted("save") ?? []) as unknown as [NewChore][]).map((e) => e[0]);
  }

  it("BUB-16: a chore with a title but no first due date is not saved", async () => {
    const wrapper = await openForm();
    await fill(wrapper);
    await wrapper.find('[data-testid="first-due"]').setValue("");
    await save(wrapper);
    expect(puts).toHaveLength(0);
    expect(wrapper.find('[role="alert"]').text()).toBe("Choose when the chore is first due.");
  });

  it.each(["", "0", "-1", "1.5", "0.5"])("BUB-15: the form rejects the repeat interval '%s'", async (interval) => {
    const wrapper = await openForm();
    await fill(wrapper);
    await wrapper.find('[data-testid="repeat-every"]').setValue(interval);
    await save(wrapper);
    expect(puts).toHaveLength(0);
    expect(wrapper.find('[data-testid="add-chore-form"]').exists()).toBe(true);
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
  });

  it.each(["2027-02-30", "2027-02-29", "2100-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "2027-01-32"])(
    "BUB-17: the form rejects the impossible date %s",
    async (date) => {
      const wrapper = await standalone();
      const input = wrapper.find('[data-testid="first-due"]');
      // A browser date input normally clears impossible dates; pass one through to check the form itself.
      (input.element as HTMLInputElement).type = "text";
      await input.setValue(date);
      await saveForm(wrapper);
      expect(saved(wrapper)).toHaveLength(0);
      expect(wrapper.find('[role="alert"]').text()).toMatch(/real calendar date/i);
    }
  );

  it.each(["2028-02-29", "2000-02-29", "2027-02-28", "0005-01-01"])(
    "BUB-17: the form accepts the real date %s",
    async (date) => {
      const wrapper = await standalone();
      await wrapper.find('[data-testid="first-due"]').setValue(date);
      await wrapper.find('[data-testid="repeat-every"]').setValue("1");
      await saveForm(wrapper);
      expect(saved(wrapper)).toEqual([
        { title: "Clean the gutters", repeat: { every: 1, unit: "weeks" }, firstDueDate: date },
      ]);
    }
  );
});

async function saveForm(wrapper: VueWrapper) {
  await wrapper.find("form").trigger("submit");
  await settle();
}

describe("H-348 — keyboard and focus", () => {
  it("opening the form moves focus into it", async () => {
    const wrapper = await openForm();
    const form = wrapper.find('[data-testid="add-chore-form"]').element;
    expect(form.contains(document.activeElement)).toBe(true);
  });

  it.each(["cancel", "save"])("closing the form by %s returns focus to the add button", async (action) => {
    const wrapper = await openForm();
    if (action === "cancel") {
      await wrapper.find('[data-testid="cancel-add"]').trigger("click");
      await settle();
    } else {
      await fill(wrapper);
      await save(wrapper);
    }
    expect(document.activeElement).toBe(wrapper.find('[data-testid="add-chore-button"]').element);
  });

  it("Tab and Shift+Tab keep focus inside the form", async () => {
    const wrapper = await openForm();
    const cancel = wrapper.find('[data-testid="cancel-add"]').element as HTMLElement;
    const submit = wrapper.find('[data-testid="save-chore"]').element as HTMLElement;
    submit.focus();
    submit.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cancel);
    cancel.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(submit);
  });

  it("arrow keys change the repeat unit and keep one unit in the tab order", async () => {
    const wrapper = await openForm();
    const get = (u: string) => wrapper.find(`[data-testid="repeat-unit-${u}"]`);
    expect(get("months").attributes("tabindex")).toBe("0");
    expect(get("days").attributes("tabindex")).toBe("-1");
    expect(get("weeks").attributes("tabindex")).toBe("-1");

    (get("months").element as HTMLElement).focus();
    await get("months").trigger("keydown", { key: "ArrowRight" });
    expect(get("days").attributes("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(get("days").element);

    await get("days").trigger("keydown", { key: "ArrowLeft" });
    expect(get("months").attributes("aria-checked")).toBe("true");
    await get("months").trigger("keydown", { key: "ArrowUp" });
    expect(get("weeks").attributes("aria-checked")).toBe("true");
    await get("weeks").trigger("keydown", { key: "ArrowDown" });
    expect(get("months").attributes("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(get("months").element);
    expect(wrapper.get('[role="radiogroup"][aria-label="Repeat unit"]').findAll('[role="radio"]').filter((r) => r.attributes("tabindex") === "0")).toHaveLength(1);
  });
});

function cssRules(file: string, selector: string): Record<string, string> {
  const source = readFileSync(resolve(process.cwd(), file), "utf8");
  const style = source.slice(source.indexOf("<style"));
  const result: Record<string, string> = {};
  for (const block of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = block[1].replace(/^[\s\S]*<style[^>]*>/, "").split(",").map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    for (const decl of block[2].split(";")) {
      const colon = decl.indexOf(":");
      if (colon >= 0) result[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim();
    }
  }
  return result;
}

describe("H-348 — touch target sizes", () => {
  it.each([
    ["apps/web/src/AddChoreForm.vue", ".step"],
    ["apps/web/src/AddChoreForm.vue", ".every-input"],
    ["apps/web/src/AddChoreForm.vue", ".cancel"],
    ["apps/web/src/AddChoreForm.vue", ".segments button"],
    ["apps/web/src/AddChoreForm.vue", ".primary"],
    ["apps/web/src/AddChoreForm.vue", ".input"],
    ["apps/web/src/App.vue", ".signout-btn"],
    ["apps/web/src/App.vue", ".add-btn"],
  ])("%s %s is at least 44px tall", (file, selector) => {
    const css = cssRules(file, selector);
    const heights = [css.height, css["min-height"]].filter(Boolean).map((v) => parseFloat(v!));
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.max(...heights)).toBeGreaterThanOrEqual(44);
    if (selector === ".step" || selector === ".cancel" || selector === ".add-btn" || selector === ".signout-btn") {
      const widths = [css.width, css["min-width"]].filter(Boolean).map((v) => parseFloat(v!));
      expect(Math.max(0, ...widths)).toBeGreaterThanOrEqual(44);
    }
  });
});
