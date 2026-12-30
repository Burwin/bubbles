// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function styleElement(css: string, parent: HTMLElement = document.head): HTMLStyleElement {
  const style = document.createElement("style");
  // jsdom does not parse env(); use distinct named variables to check each side.
  style.textContent = css.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)\s*,\s*0px\s*\)/g, "var(--safe-$1)");
  parent.appendChild(style);
  return style;
}

function standaloneRules(sheet: CSSStyleSheet): CSSStyleRule[] {
  const result: CSSStyleRule[] = [];
  for (const rule of Array.from(sheet.cssRules)) {
    const media = rule as CSSMediaRule;
    if (media.media && media.media.mediaText.replace(/\s/g, "") === "(display-mode:standalone)") {
      result.push(...(Array.from(media.cssRules) as unknown as CSSStyleRule[]));
    }
  }
  return result;
}

describe("add-chore screen in the installed app", () => {
  it("keeps the full-screen form inside all four safe-area insets", () => {
    const source = readFileSync(resolve(process.cwd(), "apps/web/src/AddChoreForm.vue"), "utf8");
    const index = new DOMParser().parseFromString(
      readFileSync(resolve(process.cwd(), "apps/web/index.html"), "utf8"),
      "text/html"
    );
    expect(index.querySelector('meta[name="viewport"]')?.getAttribute("content")).toContain("viewport-fit=cover");

    const css = source.slice(source.indexOf("<style"), source.lastIndexOf("</style>")).replace(/^<style[^>]*>/, "");
    const existing = styleElement(index.querySelector("style")!.textContent!);
    const added = styleElement(css);
    try {
      const appRule = standaloneRules(existing.sheet!).find((r) => r.selectorText === "#app");
      const formRule = standaloneRules(added.sheet!).find((r) => r.selectorText === ".fullscreen-form");
      expect(appRule).toBeDefined();
      expect(formRule).toBeDefined();
      for (const side of ["top", "right", "bottom", "left"]) {
        expect(formRule!.style.getPropertyValue("padding-" + side)).toBe("var(--safe-" + side + ")");
        expect(formRule!.style.getPropertyValue("padding-" + side)).toBe(
          appRule!.style.getPropertyValue("padding-" + side)
        );
      }
      const base = Array.from(added.sheet!.cssRules).find(
        (r) => (r as CSSStyleRule).selectorText === ".fullscreen-form"
      ) as CSSStyleRule;
      expect(base.style.position).toBe("fixed");
      expect(base.style.getPropertyValue("overflow-y")).toBe("auto");
    } finally {
      existing.remove();
      added.remove();
    }
  });
});
