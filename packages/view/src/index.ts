import type { WeightedItem } from "@bubbles/core";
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
  depth: number;
}

export const BUBBLE_THEME = {
  mainColor: "",
  coolBackground: "",
};

export function packBubbles(
  _items: WeightedItem[],
  _options?: { width?: number; height?: number; maxBubbles?: number; gap?: number }
): PackResult {
  throw new Error("Not implemented");
}

export function getBubbleTone(_weight: number): BubbleTone {
  throw new Error("Not implemented");
}

export { BubbleView };
