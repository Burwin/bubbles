<script setup lang="ts">
import { computed } from "vue";
import type { WeightedItem } from "@bubbles/core";
import { BUBBLE_THEME, formatDueLabel, getBubbleTone, packBubbles } from "./index";

const props = withDefaults(
  defineProps<{
    items: WeightedItem[];
    width?: number;
    height?: number;
    maxBubbles?: number;
  }>(),
  {
    width: 375,
    height: 540,
    maxBubbles: 10,
  }
);

// H-350, BUB-42: a quick tap on a bubble (or a chore in the list) selects it.
// A press held longer than a quick tap is not a tap, so a later hold-to-pop
// gesture can use longer presses without opening the details.
const emit = defineEmits<{ select: [id: string] }>();
const QUICK_TAP_MAX_MS = 500;
const TAP_MOVE_TOLERANCE_PX = 12;
let press: { id: string; at: number; x: number; y: number } | null = null;

function onPressStart(id: string, e: PointerEvent) {
  press = { id, at: Date.now(), x: e.clientX, y: e.clientY };
}

function onPressEnd(id: string, e: PointerEvent) {
  const started = press;
  press = null;
  if (!started || started.id !== id) return;
  const held = Date.now() - started.at;
  const moved = Math.hypot(e.clientX - started.x, e.clientY - started.y);
  if (held <= QUICK_TAP_MAX_MS && moved <= TAP_MOVE_TOLERANCE_PX) emit("select", id);
}

function onPressCancel() {
  press = null;
}

function onKeySelect(id: string, e: KeyboardEvent) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    emit("select", id);
  }
}

const packed = computed(() =>
  packBubbles(props.items, {
    width: props.width,
    height: props.height,
    maxBubbles: props.maxBubbles,
  })
);

function titleFontSize(diameter: number, title: string): string {
  const lengthFactor = title.length > 28 ? 0.84 : title.length > 20 ? 0.92 : 1;
  const px = Math.max(9.5, Math.min(16.5, diameter * 0.122 * lengthFactor));
  return `${px.toFixed(1)}px`;
}

function subFontSize(diameter: number): string {
  const px = Math.max(8.5, Math.min(12, diameter * 0.092));
  return `${px.toFixed(1)}px`;
}
</script>

<template>
  <section class="bv-root" :style="{ background: BUBBLE_THEME.coolBackground, color: BUBBLE_THEME.textPrimary }">
    <div
      class="bv-canvas"
      data-testid="bubble-canvas"
      :style="{ width: `${width}px`, height: `${height}px` }"
    >
      <div
        v-for="b in packed.bubbles"
        :key="b.item.id"
        data-testid="bubble"
        :data-id="b.item.id"
        :data-center="b.isCenter ? 'true' : 'false'"
        :data-weight="b.item.weight.toFixed(3)"
        class="bv-bubble"
        role="button"
        tabindex="0"
        @pointerdown="onPressStart(b.item.id, $event)"
        @pointerup="onPressEnd(b.item.id, $event)"
        @pointercancel="onPressCancel"
        @keydown="onKeySelect(b.item.id, $event)"
        :class="{ 'bv-center': b.isCenter }"
        :style="{
          left: `${(b.cx - b.diameter / 2).toFixed(2)}px`,
          top: `${(b.cy - b.diameter / 2).toFixed(2)}px`,
          width: `${b.diameter.toFixed(2)}px`,
          height: `${b.diameter.toFixed(2)}px`,
          background: getBubbleTone(b.item.weight).background,
          color: getBubbleTone(b.item.weight).color,
          borderColor: getBubbleTone(b.item.weight).borderColor,
        }"
      >
        <div class="bv-inner" :style="{ width: `${(b.diameter * (b.diameter >= 100 ? 0.82 : 0.76)).toFixed(1)}px` }">
          <div class="bv-label" :style="{ fontSize: titleFontSize(b.diameter, b.item.title) }">
            {{ b.item.title }}
          </div>
          <div
            class="bv-when"
            :style="{
              color: getBubbleTone(b.item.weight).subColor,
              fontSize: subFontSize(b.diameter),
            }"
          >
            {{ formatDueLabel(b.item.daysUntilDue) }}
          </div>
        </div>
      </div>
    </div>

    <div class="bv-legend">
      <span><i class="bv-dot" style="background: #1b5ba3"></i>Overdue</span>
      <span><i class="bv-dot" style="background: #83b2e3"></i>Due soon</span>
      <span><i class="bv-dot" style="background: #d9e8f8"></i>Later</span>
    </div>

    <div v-if="packed.listItems.length > 0" class="bv-list" data-testid="overflow-list">
      <div class="bv-list-head">More chores ({{ packed.listItems.length }})</div>
      <ul>
        <li
          v-for="item in packed.listItems"
          :key="item.id"
          data-testid="list-item"
          :data-id="item.id"
          class="bv-list-row"
          role="button"
          tabindex="0"
          @pointerdown="onPressStart(item.id, $event)"
          @pointerup="onPressEnd(item.id, $event)"
          @pointercancel="onPressCancel"
          @keydown="onKeySelect(item.id, $event)"
        >
          <span
            class="bv-list-dot"
            :style="{ background: getBubbleTone(item.weight).background }"
          ></span>
          <span class="bv-list-title">{{ item.title }}</span>
          <span class="bv-list-when">{{ formatDueLabel(item.daysUntilDue) }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.bv-root {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  font-family: "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.bv-canvas {
  position: relative;
  margin: 0 auto;
  overflow: hidden;
}
.bv-bubble {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
  position: absolute;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  border: 1px solid rgba(255, 255, 255, 0.65);
  box-shadow: 0 4px 14px rgba(20, 68, 125, 0.09), inset 0 -5px 12px rgba(15, 58, 110, 0.05);
  box-sizing: border-box;
  overflow: hidden;
}
.bv-center {
  box-shadow: 0 12px 28px rgba(20, 68, 125, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.3);
  z-index: 3;
}
.bv-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.bv-label {
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.025em;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: break-word;
  hyphens: auto;
  max-width: 100%;
}
.bv-when {
  font-weight: 600;
  margin-top: 3px;
  line-height: 1.15;
  white-space: nowrap;
}
.bv-legend {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16px;
  font-size: 11.5px;
  font-weight: 600;
  color: #45607d;
  padding: 8px 0 14px;
}
.bv-legend span {
  display: flex;
  align-items: center;
  gap: 5px;
}
.bv-dot {
  width: 10px;
  height: 10px;
  display: inline-block;
  border-radius: 50%;
  border: 1px solid #b4cce6;
}
.bv-list {
  width: 100%;
  max-width: 375px;
  padding: 4px 18px 28px;
  box-sizing: border-box;
}
.bv-list-head {
  font-size: 12.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #45607d;
  margin-bottom: 8px;
}
.bv-list ul {
  list-style: none;
  margin: 0;
  padding: 0;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid #d5e2f1;
  border-radius: 18px;
  overflow: hidden;
}
.bv-list-row {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid #e6eef7;
  font-size: 14px;
}
.bv-list-row:last-child {
  border-bottom: none;
}
.bv-list-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: none;
  border: 1px solid #b4cce6;
}
.bv-list-title {
  font-weight: 650;
  color: #122c4a;
  flex: 1;
}
.bv-list-when {
  font-size: 12px;
  font-weight: 600;
  color: #45607d;
  white-space: nowrap;
}
</style>
