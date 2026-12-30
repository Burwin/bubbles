<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { formatIsoDate, parseIsoDate, type WeightedItem } from "@bubbles/core";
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
//
// Bubbles and list rows are native buttons, so activation arrives as a click:
// after a pointer tap, or on its own from the keyboard or assistive technology.
// A click that follows a pointer press opens the details only when that press
// was a quick tap; a click with no pointer press opens them directly.
const emit = defineEmits<{ select: [id: string]; complete: [id: string] }>();
const QUICK_TAP_MAX_MS = 500;
const TAP_MOVE_TOLERANCE_PX = 12;

type Press = {
  id: string;
  pointerId: number;
  at: number;
  x: number;
  y: number;
  moved: boolean;
};
let press: Press | null = null;
// Result of the last pointer press, read by the click that follows it. A touch click can
// arrive after a timer would already have run, so the result stays until the next press or click.
let finishedPress: { id: string; tap: boolean } | null = null;

function setFinished(result: { id: string; tap: boolean } | null) {
  finishedPress = result;
}

function samePointer(e: PointerEvent, pointerId: number): boolean {
  return e.pointerId === undefined || pointerId === undefined || e.pointerId === pointerId;
}

function onPressStart(id: string, e: PointerEvent) {
  // Only the main button of the primary pointer starts a press.
  if (typeof e.button === "number" && e.button !== 0) return;
  if (e.isPrimary === false) {
    // A secondary pointer (a second finger) never opens details, even if a click follows it.
    if (!press) setFinished({ id, tap: false });
    return;
  }
  if (press && !samePointer(e, press.pointerId)) return;
  setFinished(null);
  suppressNextClick = false;
  press = {
    id,
    pointerId: e.pointerId,
    at: performance.now(),
    x: e.clientX,
    y: e.clientY,
    moved: false,
  };
  const kind: HoldKind = (e.currentTarget as Element | null)?.getAttribute?.("data-testid") === "list-item" ? "list" : "bubble";
  startHold(id, kind, e);
  const target = e.currentTarget as Element & { setPointerCapture?: (id: number) => void };
  if (typeof e.pointerId === "number" && typeof target?.setPointerCapture === "function") {
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Capture is optional; touch already has it implicitly.
    }
  }
}

function onPressMove(e: PointerEvent) {
  if (!press || !samePointer(e, press.pointerId)) return;
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_MOVE_TOLERANCE_PX) {
    // Once the pointer has moved past the tolerance, returning to the start does not undo it.
    press.moved = true;
    cancelHold();
  }
}

function onPressEnd(id: string, e: PointerEvent) {
  if (!press || !samePointer(e, press.pointerId)) return;
  const started = press;
  press = null;
  const held = performance.now() - started.at;
  const moved = started.moved || Math.hypot(e.clientX - started.x, e.clientY - started.y) > TAP_MOVE_TOLERANCE_PX;
  const wasHolding = hold.value !== null;
  clearHold();
  const tap = started.id === id && held <= QUICK_TAP_MAX_MS && !moved && !suppressNextClick;
  if (!tap && (wasHolding || held > QUICK_TAP_MAX_MS || suppressNextClick)) suppressNextClick = true;
  setFinished({ id, tap });
}

function onPressCancel(e: PointerEvent) {
  if (press && !samePointer(e, press.pointerId)) return;
  const id = press?.id ?? "";
  press = null;
  cancelHold();
  setFinished({ id, tap: false });
}

function onKeyboardActivate(id: string, e: KeyboardEvent) {
  // Enter or Space on a focused button activates it from the keyboard.
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault();
  setFinished(null);
  emit("select", id);
}

function onClickCapture(e: MouseEvent) {
  // BUB-73: a click that follows a hold is swallowed even if it lands on another chore.
  if (suppressNextClick && e.detail !== 0) {
    suppressNextClick = false;
    e.preventDefault();
    e.stopPropagation();
  }
}

function onClick(id: string, e: MouseEvent) {
  const finished = finishedPress;
  setFinished(null);
  if (suppressNextClick && e.detail !== 0) {
    suppressNextClick = false;
    return;
  }
  suppressNextClick = false;
  // A click from a pointer has detail >= 1. A click with detail 0 and no pointer press
  // comes from assistive technology.
  if (e.detail === 0) {
    emit("select", id);
    return;
  }
  if (finished && finished.tap && finished.id === id) emit("select", id);
}


// H-351, BUB-49..BUB-52, BUB-70..BUB-73: holding a bubble or a list chore for 1 second
// marks it done. The ring fills from the moment the press starts. A press of up to
// half a second is still a quick tap (see above).
const HOLD_MS = 1000;
const RING_RADIUS = 46;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

type HoldKind = "bubble" | "list";
type Hold = {
  id: string;
  kind: HoldKind;
  pointerId: number;
  started: number;
};
const hold = ref<Hold | null>(null);
const holdProgress = ref(0);
let holdFrame: number | null = null;
let holdTimer: ReturnType<typeof setTimeout> | null = null;
// After a hold ends without a quick tap, the click that follows the release must not
// open details, even if the chore moved and the click lands on a different chore.
let suppressNextClick = false;

function stopHoldTimers() {
  if (holdFrame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(holdFrame);
  holdFrame = null;
  if (holdTimer !== null) clearTimeout(holdTimer);
  holdTimer = null;
}

function clearHold() {
  stopHoldTimers();
  hold.value = null;
  holdProgress.value = 0;
}

function tickHold() {
  const current = hold.value;
  if (!current) return;
  const elapsed = performance.now() - current.started;
  holdProgress.value = Math.max(0, Math.min(1, elapsed / HOLD_MS));
  if (elapsed >= HOLD_MS) {
    completeHold();
    return;
  }
  if (typeof requestAnimationFrame === "function") {
    holdFrame = requestAnimationFrame(tickHold);
  }
}

function completeHold() {
  const current = hold.value;
  if (!current) return;
  holdProgress.value = 1;
  stopHoldTimers();
  // The ring and hint go away once the hold has marked the chore done.
  hold.value = null;
  suppressNextClick = true;
  emit("complete", current.id);
}

function startHold(id: string, kind: HoldKind, e: PointerEvent) {
  clearHold();
  hold.value = { id, kind, pointerId: e.pointerId, started: performance.now() };
  holdProgress.value = 0;
  holdTimer = setTimeout(completeHold, HOLD_MS);
  if (typeof requestAnimationFrame === "function") holdFrame = requestAnimationFrame(tickHold);
}

function cancelHold() {
  if (!hold.value) return;
  suppressNextClick = true;
  clearHold();
}

const holdHint = computed(() => {
  if (!hold.value) return "";
  return hold.value.kind === "bubble"
    ? "Keep holding to pop · Release to cancel"
    : "Keep holding to mark done · Release to cancel";
});

function ringOffset(progress: number): number {
  return RING_LENGTH * (1 - progress);
}

function localToday(): string {
  return formatIsoDate(parseIsoDate(new Date()));
}

// The list shows "Done today" beside a chore on the day it was marked done.
function listWhen(item: WeightedItem): string {
  if (item.lastDoneDate && item.lastDoneDate === localToday()) return "Done today";
  return formatDueLabel(item.daysUntilDue);
}

function onWindowPointerUp(e: PointerEvent) {
  if (!press || !samePointer(e, press.pointerId)) return;
  // The pressed chore may have been removed when it popped, so the release can land elsewhere.
  onPressEnd(press.id, e);
}

function onWindowPointerCancel(e: PointerEvent) {
  onPressCancel(e);
}

function onWindowPointerDownCapture(e: PointerEvent) {
  // A new press starts a new gesture. If the previous hold ended without a click,
  // that must not swallow a later click on another control.
  if (e.isPrimary === false || (typeof e.button === "number" && e.button !== 0)) return;
  suppressNextClick = false;
}

function onWindowClickCapture(e: MouseEvent) {
  // BUB-73: the release after a hold can land outside the bubble view, for example on Add a chore.
  if (!suppressNextClick || e.detail === 0) return;
  suppressNextClick = false;
  const root = (e.target as Element | null)?.closest?.(".bv-root");
  if (root) return;
  e.preventDefault();
  e.stopPropagation();
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerup", onWindowPointerUp);
  window.addEventListener("pointercancel", onWindowPointerCancel);
  window.addEventListener("click", onWindowClickCapture, true);
  window.addEventListener("pointerdown", onWindowPointerDownCapture, true);
}

onBeforeUnmount(() => {
  clearHold();
  if (typeof window !== "undefined") {
    window.removeEventListener("pointerup", onWindowPointerUp);
    window.removeEventListener("pointercancel", onWindowPointerCancel);
    window.removeEventListener("click", onWindowClickCapture, true);
    window.removeEventListener("pointerdown", onWindowPointerDownCapture, true);
  }
});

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
  <section
    class="bv-root"
    :style="{ background: BUBBLE_THEME.coolBackground, color: BUBBLE_THEME.textPrimary }"
    @click.capture="onClickCapture"
  >
    <div
      class="bv-canvas"
      data-testid="bubble-canvas"
      :style="{ width: `${width}px`, height: `${height}px` }"
    >
      <template v-for="b in packed.bubbles" :key="b.item.id">
      <button
        type="button"
        data-testid="bubble"
        :data-id="b.item.id"
        :data-center="b.isCenter ? 'true' : 'false'"
        :data-weight="b.item.weight.toFixed(3)"
        class="bv-bubble"
        @pointerdown="onPressStart(b.item.id, $event)"
        @contextmenu.prevent
        @pointermove="onPressMove"
        @pointerup="onPressEnd(b.item.id, $event)"
        @pointercancel="onPressCancel"
        @click="onClick(b.item.id, $event)"
        @keydown="onKeyboardActivate(b.item.id, $event)"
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
      </button>
      <svg
        v-if="hold && hold.kind === 'bubble' && hold.id === b.item.id"
        class="bv-hold-ring"
        data-testid="hold-ring"
        :data-id="b.item.id"
        :data-progress="holdProgress.toFixed(3)"
        :style="{
          left: (b.cx - b.diameter / 2 - 10).toFixed(2) + 'px',
          top: (b.cy - b.diameter / 2 - 10).toFixed(2) + 'px',
          width: (b.diameter + 20).toFixed(2) + 'px',
          height: (b.diameter + 20).toFixed(2) + 'px',
        }"
        viewBox="0 0 100 100"
        aria-hidden="true"
      >
        <circle class="bv-hold-ring-track" cx="50" cy="50" r="46" />
        <circle
          class="bv-hold-ring-progress"
          cx="50"
          cy="50"
          r="46"
          :stroke-dasharray="RING_LENGTH"
          :stroke-dashoffset="ringOffset(holdProgress)"
        />
      </svg>
      </template>
    </div>

    <div class="bv-legend">
      <span><i class="bv-dot" style="background: #1b5ba3"></i>Overdue</span>
      <span><i class="bv-dot" style="background: #83b2e3"></i>Due soon</span>
      <span><i class="bv-dot" style="background: #d9e8f8"></i>Later</span>
    </div>

    <div v-if="packed.listItems.length > 0" class="bv-list" data-testid="overflow-list">
      <div class="bv-list-head">More chores ({{ packed.listItems.length }})</div>
      <ul>
        <li v-for="item in packed.listItems" :key="item.id" class="bv-list-item">
          <button
            type="button"
            data-testid="list-item"
            :data-id="item.id"
            class="bv-list-row"
            @pointerdown="onPressStart(item.id, $event)"
            @contextmenu.prevent
            @pointermove="onPressMove"
            @pointerup="onPressEnd(item.id, $event)"
            @pointercancel="onPressCancel"
            @click="onClick(item.id, $event)"
            @keydown="onKeyboardActivate(item.id, $event)"
          >
            <span class="bv-list-mark">
              <span
                class="bv-list-dot"
                :style="{ background: getBubbleTone(item.weight).background }"
              ></span>
              <svg
                v-if="hold && hold.kind === 'list' && hold.id === item.id"
                class="bv-list-hold-ring"
                data-testid="hold-ring"
                :data-id="item.id"
                :data-progress="holdProgress.toFixed(3)"
                viewBox="0 0 100 100"
                aria-hidden="true"
              >
                <circle class="bv-hold-ring-track" cx="50" cy="50" r="46" />
                <circle
                  class="bv-hold-ring-progress"
                  cx="50"
                  cy="50"
                  r="46"
                  :stroke-dasharray="RING_LENGTH"
                  :stroke-dashoffset="ringOffset(holdProgress)"
                />
              </svg>
            </span>
            <span class="bv-list-title">{{ item.title }}</span>
            <span class="bv-list-when">{{ listWhen(item) }}</span>
          </button>
        </li>
      </ul>
    </div>

    <div v-if="holdHint" class="bv-hold-hint" data-testid="hold-hint" role="status">{{ holdHint }}</div>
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
  overflow: visible;
}
.bv-bubble {
  appearance: none;
  -webkit-appearance: none;
  font: inherit;
  padding: 0;
  margin: 0;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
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
.bv-list-item {
  border-bottom: 1px solid #e6eef7;
}
.bv-list-item:last-child {
  border-bottom: none;
}
.bv-list-row {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
  color: inherit;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  font-size: 14px;
}
.bv-list-mark {
  position: relative;
  width: 22px;
  height: 22px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.bv-list-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: none;
  border: 1px solid #b4cce6;
}
.bv-list-hold-ring {
  position: absolute;
  inset: 0;
  width: 22px;
  height: 22px;
  pointer-events: none;
  transform: rotate(-90deg);
}
.bv-list-title {
  font-weight: 650;
  color: #122c4a;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.bv-list-when {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: #45607d;
  white-space: nowrap;
}

.bv-hold-ring {
  position: absolute;
  pointer-events: none;
  z-index: 5;
  transform: rotate(-90deg);
  overflow: visible;
}
.bv-hold-ring-track,
.bv-hold-ring-progress {
  fill: none;
  stroke-width: 6;
}
.bv-hold-ring-track {
  stroke: #c5daf3;
}
.bv-hold-ring-progress {
  stroke: #0f3d75;
  stroke-linecap: round;
}
.bv-hold-hint {
  position: fixed;
  left: 50%;
  bottom: calc(22px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  min-width: 210px;
  max-width: calc(100vw - 32px);
  border-radius: 30px;
  background: #12365f;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  font-size: 15px;
  font-weight: 750;
  text-align: center;
  box-shadow: 0 9px 24px #12365f40;
  z-index: 8;
  pointer-events: none;
}
</style>
