// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { scoreItems } from "@bubbles/core";
import BubbleView from "./BubbleView.vue";

function css(selector: string): string {
  const source = readFileSync(resolve(process.cwd(), "packages/view/src/BubbleView.vue"), "utf8");
  const start = source.indexOf("\n" + selector + " {");
  if (start < 0) return "";
  return source.slice(start, source.indexOf("}", start));
}

describe("BUB-38 — chores in the list", () => {
  it("BUB-38: long unbroken titles wrap inside the More chores list", () => {
    const title = "A".repeat(150);
    const items = scoreItems(
      Array.from({ length: 15 }, (_, i) => ({
        id: String(i),
        sourceId: "home",
        title,
        repeat: { every: 10, unit: "days" as const },
        firstDueDate: "2027-01-01",
      })),
      "2027-01-01"
    );
    const wrapper = mount(BubbleView, { props: { items } });
    expect(wrapper.find(".bv-list-title").text()).toBe(title);
    expect(css(".bv-list-title")).toMatch(/min-width:\s*0\s*;/);
    expect(css(".bv-list-title")).toMatch(/overflow-wrap:\s*anywhere\s*;/);
    expect(css(".bv-list-when")).toMatch(/flex(?:-shrink)?:\s*(?:none|0)\s*;/);
    wrapper.unmount();
  });
});
