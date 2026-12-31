import { compareHeaviestFirst, weightRatio, type WeightedItem } from "@bubbles/core";
import BubbleView from "./BubbleView.vue";

export interface PlacedBubble {
  item: WeightedItem;
  cx: number;
  cy: number;
  diameter: number;
  isCenter: boolean;
}

export interface PackResult {
  bubbles: PlacedBubble[];
  listItems: WeightedItem[];
}

export interface BubbleTone {
  background: string;
  color: string;
  subColor: string;
  borderColor: string;
  depth: number;
}

// BUB-59 & BUB-60: blue main color on a cool background
export const BUBBLE_THEME = {
  mainColor: "#1b5ba3",
  coolBackground: "radial-gradient(ellipse at 50% 48%, #fafcff 0%, #eef3fa 65%, #e3ebf6 100%)",
  textPrimary: "#122c4a",
  textMuted: "#45607d",
};

/**
 * BUB-61: Bubbles are a deeper shade of blue the closer their chores are
 * to being due or the more overdue they are.
 */
export function getBubbleTone(weight: number): BubbleTone {
  if (weight >= 1.5) {
    return {
      background: "radial-gradient(circle at 30% 20%, #0f3d75 0%, #144b8f 85%)",
      color: "#ffffff",
      subColor: "#d9e9fb",
      borderColor: "rgba(255,255,255,0.4)",
      depth: 1.0,
    };
  }
  if (weight >= 1.0) {
    return {
      background: "radial-gradient(circle at 30% 20%, #19569c 0%, #1f64b0 85%)",
      color: "#ffffff",
      subColor: "#e2eefb",
      borderColor: "rgba(255,255,255,0.5)",
      depth: 0.85,
    };
  }
  if (weight >= 0.75) {
    return {
      background: "radial-gradient(circle at 30% 20%, #98c2ec 0%, #83b2e3 85%)",
      color: "#102e4f",
      subColor: "#244a70",
      borderColor: "#b8d4f2",
      depth: 0.55,
    };
  }
  if (weight >= 0.45) {
    return {
      background: "radial-gradient(circle at 30% 20%, #cce0f6 0%, #bad4f0 85%)",
      color: "#16385c",
      subColor: "#355a80",
      borderColor: "#c8ddf3",
      depth: 0.3,
    };
  }
  return {
    background: "radial-gradient(circle at 30% 20%, #e7f1fb 0%, #d9e8f8 85%)",
    color: "#224468",
    subColor: "#4a6989",
    borderColor: "#cfe0f2",
    depth: 0.12,
  };
}

export function formatDueLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) {
    const overdue = Math.abs(daysUntilDue);
    return overdue === 1 ? "1 day overdue" : `${overdue} days overdue`;
  }
  if (daysUntilDue === 0) return "Due today";
  if (daysUntilDue === 1) return "Due tomorrow";
  if (daysUntilDue < 45) return `In ${daysUntilDue} days`;
  const months = Math.round(daysUntilDue / 30);
  return months === 1 ? "In 1 month" : `In ${months} months`;
}

// BUB-105: the weight includes importance.
const MIN_BUBBLE_WEIGHT = 0.5;

/**
 * Packs up to maxBubbles (default 10) bubbles around the heaviest bubble in the center.
 * - BUB-36: at most 10 bubbles, starting with the heaviest.
 * - BUB-37: fewer than 10 when larger bubbles crowd out the rest.
 * - BUB-38: remaining items returned in listItems.
 * - BUB-39: heaviest bubble sits at (width/2, height/2).
 * - BUB-40: other bubbles packed tightly around the center without overlap.
 * - BUB-41: every bubble's diameter is strictly proportional to its weight (weight * scale).
 * - BUB-105: a chore shows as a bubble only once its weight, including importance, is at least 50%.
 */
export function packBubbles(
  items: WeightedItem[],
  options: { width?: number; height?: number; maxBubbles?: number; gap?: number; padding?: number } = {}
): PackResult {
  const width = options.width ?? 375;
  const height = options.height ?? 540;
  const maxBubbles = options.maxBubbles ?? 10;
  const gap = options.gap ?? 6;
  const padding = options.padding ?? 8;

  if (items.length === 0) {
    return { bubbles: [], listItems: [] };
  }

  const sorted = [...items].sort(compareHeaviestFirst);
  const heaviest = sorted[0];
  if (!(heaviest.weight >= MIN_BUBBLE_WEIGHT)) {
    return { bubbles: [], listItems: sorted };
  }

  const minSide = Math.min(width, height);
  // Larger overdue weights grow the center bubble, naturally crowding out smaller slots (BUB-37)
  const urgencyFactor = Math.min(1.45, Math.max(0.95, heaviest.weight));
  const centerDiameter = Math.min(minSide * 0.44, Math.max(96, minSide * 0.29 * urgencyFactor));

  const cx0 = width / 2;
  const cy0 = height / 2;

  const bubbles: PlacedBubble[] = [
    {
      item: heaviest,
      cx: cx0,
      cy: cy0,
      diameter: centerDiameter,
      isCenter: true,
    },
  ];
  const listItems: WeightedItem[] = [];

  const fits = (x: number, y: number, r: number): boolean => {
    if (x - r < padding || x + r > width - padding) return false;
    if (y - r < padding || y + r > height - padding) return false;
    for (const placed of bubbles) {
      const dist = Math.hypot(x - placed.cx, y - placed.cy);
      if (dist < r + placed.diameter / 2 + gap - 0.01) {
        return false;
      }
    }
    return true;
  };

  for (let idx = 1; idx < sorted.length; idx++) {
    const item = sorted[idx];
    if (bubbles.length >= maxBubbles || !(item.weight >= MIN_BUBBLE_WEIGHT)) {
      listItems.push(item);
      continue;
    }

    const diameter = centerDiameter * weightRatio(item, heaviest);
    const r = diameter / 2;
    if (diameter < 44) {
      listItems.push(item);
      continue;
    }

    // Find the closest valid non-overlapping spot around the center
    let best: { x: number; y: number; dist: number } | null = null;

    // 1. Try tangent points around each already-placed bubble
    const angleSteps = 48;
    for (const placed of bubbles) {
      const ringDist = placed.diameter / 2 + r + gap;
      for (let s = 0; s < angleSteps; s++) {
        const theta = (s / angleSteps) * Math.PI * 2 - Math.PI / 2;
        const x = placed.cx + Math.cos(theta) * ringDist;
        const y = placed.cy + Math.sin(theta) * ringDist;
        if (fits(x, y, r)) {
          const dist = Math.hypot(x - cx0, y - cy0);
          if (!best || dist < best.dist) {
            best = { x, y, dist };
          }
        }
      }
    }

    if (best) {
      bubbles.push({
        item,
        cx: best.x,
        cy: best.y,
        diameter,
        isCenter: false,
      });
    } else {
      listItems.push(item);
    }
  }

  return { bubbles, listItems };
}

export { BubbleView };
export { default as ChoreDetails } from "./ChoreDetails.vue";
