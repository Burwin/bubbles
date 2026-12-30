// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { scoreItems } from "@bubbles/core";
import { ChoreDetails } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES } from "@bubbles/adapter-home-maintenance";

function styleElement(css: string): HTMLStyleElement {
  const style = document.createElement("style");
  // jsdom does not parse env(); substitute distinct named variables for each side.
  style.textContent = css.replace(
    /env\(\s*safe-area-inset-(top|right|bottom|left)\s*,\s*0px\s*\)/g,
    "var(--safe-$1)"
  );
  document.head.appendChild(style);
  return style;
}

function standaloneRule(style: HTMLStyleElement, selector: string): CSSStyleRule | undefined {
  for (const rule of Array.from(style.sheet!.cssRules)) {
    const media = rule as CSSMediaRule;
    if (media.media?.mediaText.replace(/\s/g, "") === "(display-mode:standalone)") {
      const match = Array.from(media.cssRules).find(
        (r) => (r as CSSStyleRule).selectorText === selector
      ) as CSSStyleRule | undefined;
      if (match) return match;
    }
  }
  return undefined;
}

describe("H-350 details screen in the installed app", () => {
  it("keeps the details and the All bubbles link inside all four safe-area insets", () => {
    const source = readFileSync(resolve(__dirname, "../../../packages/view/src/ChoreDetails.vue"), "utf8");
    const css = source.slice(source.indexOf("<style"), source.lastIndexOf("</style>")).replace(/^<style[^>]*>/, "");
    const index = new DOMParser().parseFromString(
      readFileSync(resolve(__dirname, "../index.html"), "utf8"),
      "text/html"
    );
    const item = scoreItems(homeMaintenanceAdapter.toBubbleItems([SEED_CHORES[0]]), new Date("2026-12-30T15:00:00Z"))[0];
    const wrapper = mount(ChoreDetails, { props: { item }, attachTo: document.body });
    const existing = styleElement(index.querySelector("style")!.textContent!);
    const added = styleElement(css);
    try {
      const details = standaloneRule(added, ".cd-root.full-screen");
      const app = standaloneRule(existing, "#app");
      expect(details).toBeDefined();
      expect(app).toBeDefined();

      const root = wrapper.get('[data-testid="chore-details"]').element;
      expect(root.matches(details!.selectorText)).toBe(true);
      expect(root.querySelector('[data-testid="details-back"]')!.textContent).toContain("All bubbles");
      expect(root.querySelector('[data-testid="details-title"]')).not.toBeNull();

      for (const side of ["top", "right", "bottom", "left"]) {
        expect(details!.style.getPropertyValue("padding-" + side)).toBe("var(--safe-" + side + ")");
        expect(details!.style.getPropertyValue("padding-" + side)).toBe(
          app!.style.getPropertyValue("padding-" + side)
        );
        expect(details!.style.getPropertyValue("scroll-padding-" + side)).toBe("var(--safe-" + side + ")");
      }

      const base = Array.from(added.sheet!.cssRules).find(
        (r) => (r as CSSStyleRule).selectorText === ".cd-root.full-screen"
      ) as CSSStyleRule;
      expect(base.style.position).toBe("fixed");
      expect(base.style.getPropertyValue("box-sizing")).toBe("border-box");
      expect(base.style.getPropertyValue("overflow-y")).toBe("auto");
    } finally {
      existing.remove();
      added.remove();
      wrapper.unmount();
    }
  });
});
