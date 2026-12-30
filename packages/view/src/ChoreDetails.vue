<script setup lang="ts">
import { computed } from "vue";
import type { WeightedItem } from "@bubbles/core";
import { BUBBLE_THEME, formatDueLabel } from "./index";

// H-350: full-screen details for one chore (BUB-43 to BUB-48).
const props = defineProps<{ item: WeightedItem }>();
const emit = defineEmits<{ back: [] }>();

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

// BUB-46: how often it repeats
const repeatsLabel = computed(() => {
  const { every, unit } = props.item.repeat;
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

// BUB-45: notes. The saved notes start with a "Repeats: ..." line and a "How to:" heading;
// the repeat schedule is already shown above, so the notes show the how-to steps.
const noteLines = computed(() => {
  const raw = (props.item.notes ?? "").trim();
  if (!raw) return [] as { text: string; numbered: boolean }[];
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^Repeats:/i.test(l) && !/^How to:?$/i.test(l))
    .map((l) => {
      const m = /^\d+\.\s*(.*)$/.exec(l);
      return m ? { text: m[1], numbered: true } : { text: l, numbered: false };
    });
});
const numberedNotes = computed(() => noteLines.value.length > 0 && noteLines.value.every((l) => l.numbered));
</script>

<template>
  <section
    class="cd-root full-screen"
    data-testid="chore-details"
    :data-id="item.id"
    :style="{ background: BUBBLE_THEME.coolBackground, color: BUBBLE_THEME.textPrimary }"
  >
    <div class="cd-screen">
      <nav class="cd-nav">
        <button type="button" class="cd-back" data-testid="details-back" @click="emit('back')">
          <span aria-hidden="true">‹</span> All bubbles
        </button>
      </nav>

      <div class="cd-detail">
        <div class="cd-pill" :class="`cd-pill-${statusTone}`" data-testid="details-status">{{ statusLabel }}</div>
        <h2 class="cd-title" data-testid="details-title">{{ item.title }}</h2>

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

        <template v-if="noteLines.length > 0">
          <div class="cd-section-label">Notes / how-to</div>
          <div class="cd-notes" data-testid="details-notes">
            <ol v-if="numberedNotes">
              <li v-for="(line, i) in noteLines" :key="i">{{ line.text }}</li>
            </ol>
            <template v-else>
              <p v-for="(line, i) in noteLines" :key="i">{{ line.text }}</p>
            </template>
          </div>
        </template>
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
  min-height: 100vh;
  z-index: 20;
  font-family: "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.cd-screen {
  width: 100%;
  max-width: 375px;
  margin: 0 auto;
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
.cd-notes li + li,
.cd-notes p + p {
  margin-top: 7px;
}
.cd-notes p {
  font-size: 15px;
  line-height: 1.4;
  color: #1c3d63;
}
</style>
