// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { WeightedItem } from "@bubbles/core";
import { BubbleView, BUBBLE_THEME, getBubbleTone, packBubbles } from "./index";

function makeItem(id: string, title: string, weight: number, daysUntilDue = 0): WeightedItem {
  return {
    id,
    sourceId: "home-maintenance",
    title,
    repeat: { every: 30, unit: "days" },
    firstDueDate: "2026-12-30",
    weight,
    dueDate: "2026-12-30",
    daysUntilDue,
  };
}

const sample15: WeightedItem[] = Array.from({ length: 15 }, (_, i) =>
  makeItem(`item-${i + 1}`, `Chore ${i + 1}`, Number((1.2 - i * 0.06).toFixed(3)), i - 4)
);

describe("packages/view — reusable bubble view and layout rules", () => {
  it("BUB-9: BubbleView is reusable by any app passing WeightedItem[]", () => {
    const customItems = [
      makeItem("x1", "Custom Source Item", 1.1, -3),
      makeItem("x2", "Second Custom Item", 0.7, 10),
    ];
    const wrapper = mount(BubbleView, {
      props: { items: customItems, width: 375, height: 560 },
    });
    expect(wrapper.text()).toContain("Custom Source Item");
    expect(wrapper.text()).toContain("Second Custom Item");
  });

  it("BUB-34 & BUB-35: main view shows chores as bubbles and each bubble shows its chore's title", () => {
    const wrapper = mount(BubbleView, {
      props: { items: sample15.slice(0, 5), width: 375, height: 560 },
    });
    const bubbles = wrapper.findAll('[data-testid="bubble"]');
    expect(bubbles.length).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(bubbles[i].text()).toContain(`Chore ${i + 1}`);
    }
  });

  it("BUB-36 & BUB-38: shows up to 10 heaviest chores as bubbles and remaining chores in a list", () => {
    const { bubbles, listItems } = packBubbles(sample15, { width: 375, height: 560 });
    expect(bubbles.length).toBeLessThanOrEqual(10);
    expect(bubbles.length).toBeGreaterThan(0);
    expect(bubbles[0].item.id).toBe("item-1");
    expect(bubbles.length + listItems.length).toBe(15);

    const wrapper = mount(BubbleView, {
      props: { items: sample15, width: 375, height: 560 },
    });
    const renderedBubbles = wrapper.findAll('[data-testid="bubble"]');
    const renderedList = wrapper.findAll('[data-testid="list-item"]');
    expect(renderedBubbles.length).toBe(bubbles.length);
    expect(renderedList.length).toBe(listItems.length);
    for (const li of listItems) {
      expect(wrapper.find('[data-testid="overflow-list"]').text()).toContain(li.title);
    }
  });

  it("BUB-37: shows fewer than 10 bubbles when larger bubbles crowd out the rest", () => {
    // 10 items where 6 are huge equal-weight overdue chores in a compact 375x360 canvas
    const hugeItems = Array.from({ length: 12 }, (_, i) =>
      makeItem(`big-${i + 1}`, `Huge ${i + 1}`, i < 6 ? 2.0 : 1.8, -30)
    );
    const { bubbles, listItems } = packBubbles(hugeItems, { width: 375, height: 360 });
    expect(bubbles.length).toBeLessThan(10);
    expect(listItems.length).toBe(12 - bubbles.length);
  });

  it("BUB-39 & BUB-40: heaviest bubble sits in the center and other bubbles are packed around it without overlapping", () => {
    const { bubbles } = packBubbles(sample15, { width: 375, height: 560 });
    const center = bubbles[0];
    expect(center.isCenter).toBe(true);
    expect(center.cx).toBeCloseTo(375 / 2, 1);
    expect(center.cy).toBeCloseTo(560 / 2, 1);

    for (let i = 1; i < bubbles.length; i++) {
      const b = bubbles[i];
      expect(b.isCenter).toBe(false);
      // No overlap with any earlier bubble
      for (let j = 0; j < i; j++) {
        const other = bubbles[j];
        const dist = Math.hypot(b.cx - other.cx, b.cy - other.cy);
        const minDist = (b.diameter + other.diameter) / 2 - 0.5;
        expect(dist).toBeGreaterThanOrEqual(minDist);
      }
      // Fits inside canvas bounds
      const r = b.diameter / 2;
      expect(b.cx - r).toBeGreaterThanOrEqual(0);
      expect(b.cx + r).toBeLessThanOrEqual(375);
      expect(b.cy - r).toBeGreaterThanOrEqual(0);
      expect(b.cy + r).toBeLessThanOrEqual(560);
    }
  });

  it("BUB-41: a bubble's width compared with another bubble's width matches the ratio of their weights", () => {
    const { bubbles } = packBubbles(sample15.slice(0, 6), { width: 375, height: 560 });
    expect(bubbles.length).toBeGreaterThanOrEqual(3);
    const first = bubbles[0];
    for (let i = 1; i < bubbles.length; i++) {
      const b = bubbles[i];
      const widthRatio = b.diameter / first.diameter;
      const weightRatio = b.item.weight / first.item.weight;
      expect(widthRatio).toBeCloseTo(weightRatio, 3);
    }
  });

  it("BUB-59, BUB-60, BUB-61: blue main color, cool background, deeper blue for higher weight/urgency", () => {
    // BUB-59: main color is blue (B channel dominates R and G)
    expect(BUBBLE_THEME.mainColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    const r = parseInt(BUBBLE_THEME.mainColor.slice(1, 3), 16);
    const g = parseInt(BUBBLE_THEME.mainColor.slice(3, 5), 16);
    const b = parseInt(BUBBLE_THEME.mainColor.slice(5, 7), 16);
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);

    // BUB-60: cool background
    expect(BUBBLE_THEME.coolBackground).toMatch(/#[0-9a-fA-F]{6}/);

    // BUB-61: deeper shade of blue as weight increases (closer to due or more overdue)
    const early = getBubbleTone(0.2);
    const approaching = getBubbleTone(0.8);
    const due = getBubbleTone(1.0);
    const overdue = getBubbleTone(1.6);
    expect(approaching.depth).toBeGreaterThan(early.depth);
    expect(due.depth).toBeGreaterThan(approaching.depth);
    expect(overdue.depth).toBeGreaterThanOrEqual(due.depth);
  });
});
