<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { WeightedItem } from "@bubbles/core";
import { BUBBLE_THEME, formatDueLabel } from "./index";

// H-350: full-screen details for one chore (BUB-43 to BUB-48).
const props = defineProps<{
  item: WeightedItem;
  editableNotes?: boolean;
  editableChore?: boolean;
  returnToChoreEdit?: boolean;
  returnToNotes?: boolean;
  initialScrollTop?: number;
  completable?: boolean;
  completing?: boolean;
  completionError?: string | null;
}>();
const emit = defineEmits<{ back: []; editNotes: [scrollTop: number]; editChore: [scrollTop: number]; complete: [] }>();

// Move focus into the details when they open, so keyboard and screen reader users land here.
const rootEl = ref<HTMLElement | null>(null);
onMounted(() => {
  if (props.returnToChoreEdit) {
    if (rootEl.value) rootEl.value.scrollTop = props.initialScrollTop ?? 0;
    rootEl.value?.querySelector<HTMLElement>('[data-testid="edit-chore"]')?.focus({ preventScroll: true });
    return;
  }
  if (props.returnToNotes) {
    if (rootEl.value) rootEl.value.scrollTop = props.initialScrollTop ?? 0;
    rootEl.value?.querySelector<HTMLElement>('[data-testid="edit-notes"]')?.focus({ preventScroll: true });
    return;
  }
  rootEl.value?.querySelector<HTMLElement>('[data-testid="details-title"]')?.focus({ preventScroll: true });
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

// BUB-46: how often it repeats
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// BUB-46, BUB-98: how often it repeats, or the month and day it repeats each year.
const repeatsLabel = computed(() => {
  const repeat = props.item.repeat;
  if (repeat.unit === "year") return "Every " + MONTH_NAMES[repeat.month - 1] + " " + repeat.day;
  const { every, unit } = repeat;
  if (unit === "months" && every % 12 === 0) {
    const years = every / 12;
    return years === 1 ? "Every year" : `Every ${years} years`;
  }
  if (every === 1) return `Every ${unit.replace(/s$/, "")}`;
  return `Every ${every} ${unit}`;
});

// BUB-47: when it was last done
const lastDoneLabel = computed(() =>
  props.item.lastDoneDate ? formatDate(props.item.lastDoneDate) : "Not done yet"
);

// BUB-48: when it is next due
const nextDueLabel = computed(() => formatDate(props.item.dueDate));

const statusLabel = computed(() => formatDueLabel(props.item.daysUntilDue));
const statusTone = computed(() =>
  props.item.daysUntilDue < 0 ? "overdue" : props.item.daysUntilDue <= 7 ? "soon" : "later"
);

// BUB-45: notes.
type NoteLine = { text: string; number: number | null };
type NoteBlock = { kind: "steps"; start: number; items: string[] } | { kind: "text"; text: string };

// The saved notes usually start with a "Repeats: ..." line. The repeat schedule is already
// shown above, so that line is hidden only when it says nothing more than the schedule.
// Extra information on it, such as "(fall, before the first hard freeze)", stays visible.
function schedulePhrases(every: number, unit: string): string[] {
  const phrases = [every === 1 ? `every ${unit.replace(/s$/, "")}` : `every ${every} ${unit}`];
  if (unit === "days") {
    if (every === 1) phrases.push("daily");
  } else if (unit === "weeks") {
    if (every === 1) phrases.push("weekly");
  } else if (unit === "months") {
    if (every === 1) phrases.push("monthly");
    if (every % 12 === 0) {
      const years = every / 12;
      phrases.push(years === 1 ? "yearly" : `every ${years} years`, years === 1 ? "every year" : `every ${years} years`);
    }
  }
  return phrases;
}

function isRedundantScheduleLine(line: string): boolean {
  const m = /^Repeats:\s*(.*?)\.?$/i.exec(line);
  if (!m) return false;
  const said = m[1].trim().toLowerCase();
  const repeat = props.item.repeat;
  if (repeat.unit === "year") return false;
  const { every, unit } = repeat;
  return schedulePhrases(every, unit).some((p) => p.toLowerCase() === said);
}

const noteLines = computed<NoteLine[]>(() => {
  const raw = (props.item.notes ?? "").trim();
  if (!raw) return [];
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l);
  if (lines.length > 0 && isRedundantScheduleLine(lines[0])) lines.shift();
  return lines
    .filter((l) => !/^How to:?$/i.test(l))
    .map((l) => {
      const m = /^(\d+)\.\s*(.*)$/.exec(l);
      return m ? { text: m[2], number: Number(m[1]) } : { text: l, number: null };
    });
});

// Consecutive numbered steps become their own numbered list, starting at their original
// number; plain lines stay paragraphs, so mixed notes keep their step numbers.
const noteBlocks = computed<NoteBlock[]>(() => {
  const blocks: NoteBlock[] = [];
  for (const line of noteLines.value) {
    const last = blocks[blocks.length - 1];
    if (line.number !== null) {
      if (last && last.kind === "steps" && last.start + last.items.length === line.number) {
        last.items.push(line.text);
      } else {
        blocks.push({ kind: "steps", start: line.number, items: [line.text] });
      }
    } else {
      blocks.push({ kind: "text", text: line.text });
    }
  }
  return blocks;
});
</script>

<template>
  <section
    ref="rootEl"
    class="cd-root full-screen"
    data-testid="chore-details"
    aria-labelledby="cd-details-title"
    tabindex="-1"
    :data-id="item.id"
    :style="{ background: BUBBLE_THEME.coolBackground, color: BUBBLE_THEME.textPrimary }"
  >
    <div class="cd-screen" :class="{ 'cd-completable': completable }">
      <nav class="cd-nav">
        <button type="button" class="cd-back" data-testid="details-back" @click="emit('back')">
          <span aria-hidden="true">‹</span> All bubbles
        </button>
      </nav>

      <div class="cd-detail">
        <div class="cd-pill" :class="`cd-pill-${statusTone}`" data-testid="details-status">{{ statusLabel }}</div>
        <h2 id="cd-details-title" class="cd-title" data-testid="details-title" tabindex="-1">{{ item.title }}</h2>
        <!-- BUB-74: edit this chore's title and repeat -->
        <button
          v-if="editableChore"
          type="button"
          class="cd-edit-notes cd-edit-chore"
          data-testid="edit-chore"
          @click="emit('editChore', rootEl?.scrollTop ?? 0)"
        >
          Edit chore
        </button>

        <div class="cd-card">
          <div class="cd-row" data-testid="details-repeats">
            <div class="cd-key">Repeats</div>
            <div class="cd-val">{{ repeatsLabel }}</div>
          </div>
          <div class="cd-row" data-testid="details-last-done">
            <div class="cd-key">Last done</div>
            <div class="cd-val">{{ lastDoneLabel }}</div>
          </div>
          <div class="cd-row" data-testid="details-next-due">
            <div class="cd-key">Next due</div>
            <div class="cd-val">{{ nextDueLabel }}</div>
          </div>
          <div v-if="!item.lastDoneDate" class="cd-based">
            This chore has not been marked done yet, so the next due date is its first due date.
          </div>
        </div>

        <template v-if="noteLines.length > 0 || editableNotes">
          <div class="cd-section-label" :class="{ 'cd-notes-heading': editableNotes }">
            <span>Notes / how-to</span>
            <!-- BUB-67: edit this chore's notes -->
            <button
              v-if="editableNotes"
              type="button"
              class="cd-edit-notes"
              data-testid="edit-notes"
              @click="emit('editNotes', rootEl?.scrollTop ?? 0)"
            >
              Edit notes
            </button>
          </div>
          <div v-if="noteLines.length > 0" class="cd-notes" data-testid="details-notes">
            <template v-for="(block, i) in noteBlocks" :key="i">
              <ol v-if="block.kind === 'steps'" :start="block.start">
                <li v-for="(step, j) in block.items" :key="j">{{ step }}</li>
              </ol>
              <p v-else>{{ block.text }}</p>
            </template>
          </div>
        </template>

        <div v-if="completable" class="cd-complete">
          <p v-if="completionError" class="cd-complete-error" role="alert" data-testid="details-done-error">{{ completionError }}</p>
          <!-- BUB-56, BUB-81: one tap marks this chore done and goes back to the main view. -->
          <button
            type="button"
            class="cd-mark-done"
            data-testid="details-mark-done"
            :disabled="completing"
            @click="emit('complete')"
          >
            Mark done
          </button>
          <p class="cd-complete-hint">One tap marks it done today</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.cd-root.full-screen {
  position: fixed;
  inset: 0;
  overflow-y: auto;
  width: 100%;
  box-sizing: border-box;
  z-index: 20;
  font-family: "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
}
/* The fixed screen ignores the padding on #app, so apply the same insets here. */
@media (display-mode: standalone) {
  .cd-root.full-screen {
    padding-top: env(safe-area-inset-top, 0px);
    padding-right: env(safe-area-inset-right, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    padding-left: env(safe-area-inset-left, 0px);
    scroll-padding-top: env(safe-area-inset-top, 0px);
    scroll-padding-right: env(safe-area-inset-right, 0px);
    scroll-padding-bottom: env(safe-area-inset-bottom, 0px);
    scroll-padding-left: env(safe-area-inset-left, 0px);
  }
}
.cd-screen {
  width: 100%;
  max-width: 375px;
  margin: 0 auto;
}
.cd-screen.cd-completable {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}
.cd-completable .cd-detail {
  display: flex;
  flex-direction: column;
  flex: 1;
  box-sizing: border-box;
}
.cd-complete {
  position: sticky;
  bottom: 0;
  z-index: 2;
  margin: auto -22px -24px;
  padding: 16px 22px 24px;
  background: linear-gradient(to bottom, rgba(231, 237, 247, 0.92), #e3ebf6 18%);
}
.cd-root:has(.cd-complete) {
  scroll-padding-bottom: 120px;
}
.cd-mark-done {
  width: 100%;
  min-height: 54px;
  border: 0;
  border-radius: 17px;
  background: #1b5ba3;
  color: #ffffff;
  font-family: inherit;
  font-size: 16px;
  font-weight: 750;
  cursor: pointer;
}
.cd-mark-done:disabled {
  opacity: 0.65;
  cursor: default;
}
.cd-mark-done:focus-visible {
  outline: 3px solid #122c4a;
  outline-offset: 3px;
}
.cd-complete-hint {
  text-align: center;
  font-size: 12px;
  color: #45607d;
  margin: 8px 0 0;
  font-weight: 600;
}
.cd-complete-error {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fdecec;
  color: #9e1f1f;
  font-size: 13px;
  font-weight: 600;
  text-align: center;
}
.cd-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px 0;
}
.cd-back {
  display: flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: none;
  padding: 6px 0;
  font-family: inherit;
  font-size: 15px;
  font-weight: 700;
  color: #1b5ba3;
  cursor: pointer;
}
.cd-detail {
  padding: 18px 22px 24px;
}
.cd-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 30px;
  font-size: 13px;
  font-weight: 700;
}
.cd-pill-overdue {
  background: #1b5ba3;
  color: #ffffff;
}
.cd-pill-soon {
  background: #83b2e3;
  color: #102e4f;
}
.cd-pill-later {
  background: #d9e8f8;
  color: #224468;
  border: 1px solid #cfe0f2;
}
.cd-root:focus,
.cd-title:focus {
  outline: none;
}
.cd-title {
  font-size: 29px;
  line-height: 1.1;
  letter-spacing: -0.035em;
  font-weight: 800;
  margin: 12px 0 16px;
  overflow-wrap: break-word;
}
.cd-card {
  background: #ffffff;
  border: 1px solid #d5e2f1;
  border-radius: 20px;
  padding: 0 16px;
}
.cd-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
  border-bottom: 1px solid #e6eef7;
  font-size: 14.5px;
}
.cd-row:last-child {
  border-bottom: 0;
}
.cd-key {
  font-weight: 600;
  color: #45607d;
}
.cd-val {
  margin-left: auto;
  font-weight: 750;
  text-align: right;
}
.cd-based {
  border-top: 1px solid #e6eef7;
  padding: 10px 0 12px;
  font-size: 12px;
  line-height: 1.4;
  color: #45607d;
}
.cd-section-label {
  font-size: 14px;
  font-weight: 800;
  margin: 18px 2px 8px;
}
.cd-notes {
  overflow-wrap: anywhere;
  background: #ffffff;
  border: 1px solid #d5e2f1;
  border-radius: 20px;
  padding: 14px 16px;
}
.cd-notes ol {
  padding-left: 20px;
  margin: 0;
  font-size: 15px;
  line-height: 1.4;
  color: #1c3d63;
}
.cd-notes li + li {
  margin-top: 7px;
}
.cd-notes > * + * {
  margin-top: 7px;
}
.cd-notes p {
  font-size: 15px;
  line-height: 1.4;
  color: #1c3d63;
}
.cd-notes-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cd-edit-chore {
  display: block;
  margin: 0 0 12px;
}
.cd-edit-notes {
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid #d5e2f1;
  border-radius: 22px;
  background: #ffffff;
  color: #1b5ba3;
  font-family: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
</style>
