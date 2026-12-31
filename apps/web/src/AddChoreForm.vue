<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { isChoreImportance, nearestChoreImportance, type ChoreImportance } from "@bubbles/adapter-home-maintenance";
import {
  daysInMonthChoice,
  formatIsoDate,
  isCalendarDate,
  isFixedYearRepeat,
  isRepeatWithinLimit,
  isTitleWithinLimit,
  isValidRepeatCount,
  parseIsoDate,
  type ChoreRepeat,
  type RepeatUnit,
} from "@bubbles/core";

export interface NewChore {
  title: string;
  repeat: ChoreRepeat;
  firstDueDate?: string;
  // The owner's local day, so a new fixed-time-of-year chore is first due from that day (BUB-92).
  addedOn?: string;
  notes?: string;
  importance?: number;
}

export interface ChoreEdit {
  title: string;
  repeat: ChoreRepeat;
  importance?: number;
  // The owner's local day of the edit (BUB-93).
  editedOn?: string;
}

// BUB-13, BUB-25: the same full-screen form and checks are used for adding and editing.
const props = defineProps<{ saving?: boolean; error?: string | null; editing?: ChoreEdit }>();
const emit = defineEmits<{ save: [chore: NewChore]; edit: [chore: ChoreEdit]; cancel: [] }>();

const units: { unit: RepeatUnit; label: string }[] = [
  { unit: "days", label: "Days" },
  { unit: "weeks", label: "Weeks" },
  { unit: "months", label: "Months" },
];

// BUB-75: start with the chore's current title and repeat.
const title = ref(props.editing?.title ?? "");
const editingRepeat = props.editing?.repeat;
const editingFixed = editingRepeat && isFixedYearRepeat(editingRepeat) ? editingRepeat : null;
const editingInterval = editingRepeat && !isFixedYearRepeat(editingRepeat) ? editingRepeat : null;
const every = ref<number | string>(editingInterval?.every ?? 1);
const unit = ref<RepeatUnit>(editingInterval?.unit ?? "months");

// BUB-88, BUB-89: choose between repeating every so often and at a fixed time of year.
const yearly = ref(editingFixed !== null);
function localToday(): string {
  return formatIsoDate(parseIsoDate(new Date()));
}
const todayParts = localToday().split("-").map(Number);
// A chore that isn't fixed yet starts from today's month and day.
const yearMonth = ref<number>(editingFixed?.month ?? todayParts[1]);
const yearDay = ref<number>(editingFixed?.day ?? todayParts[2]);
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const dayChoices = computed(() => Array.from({ length: daysInMonthChoice(yearMonth.value) }, (_, i) => i + 1));
watch(yearMonth, () => {
  const max = daysInMonthChoice(yearMonth.value);
  if (yearDay.value > max) yearDay.value = max;
});

function chooseKind(fixed: boolean) {
  if (props.saving) return;
  yearly.value = fixed;
}

function onKindKeydown(event: KeyboardEvent) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const fixed = event.key === "Home" ? false : event.key === "End" ? true : !yearly.value;
  chooseKind(fixed);
  const group = (event.currentTarget as HTMLElement).parentElement;
  group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[fixed ? 1 : 0]?.focus();
}
// BUB-29, BUB-30, BUB-82 to BUB-87
const importanceChoices: { value: ChoreImportance; label: string }[] = [
  { value: 0.5, label: "Low" },
  { value: 1, label: "Normal" },
  { value: 2, label: "High" },
];
const initialImportance = nearestChoreImportance(props.editing?.importance);
const importance = ref<ChoreImportance>(initialImportance);
const importanceChosen = ref(false);

function chooseImportance(value: ChoreImportance) {
  if (props.saving) return;
  importance.value = value;
  importanceChosen.value = true;
}

const firstDue = ref("");
const notes = ref("");
const triedSave = ref(false);
const dialog = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const saveButton = ref<HTMLButtonElement | null>(null);

onMounted(() => {
  heading.value?.focus();
});

// Disabling the submit button drops keyboard focus out of the dialog.
watch(
  () => props.saving,
  (saving) => {
    const root = dialog.value;
    if (!root) return;
    const active = document.activeElement;
    const lost =
      !active ||
      active === document.body ||
      active === root ||
      (active instanceof HTMLElement && active.matches(":disabled"));
    if (!lost) return;
    if (saving) root.focus({ preventScroll: true });
    else saveButton.value?.focus({ preventScroll: true });
  },
  { flush: "post" }
);

const everyNumber = computed(() => {
  if (every.value === "" || every.value === null || every.value === undefined) return 0;
  const n = Number(every.value);
  return isValidRepeatCount(n) ? n : 0;
});

const intervalText = computed(() => {
  const n = everyNumber.value || 1;
  const singular = unit.value.replace(/s$/, "");
  return n === 1 ? `${singular}` : `${n} ${unit.value}`;
});

const problem = computed(() => {
  if (!title.value.trim()) return "Give the chore a title.";
  if (!isTitleWithinLimit(title.value)) return "The title can be at most 100 characters long. Shorten it and try again.";
  if (!yearly.value) {
    if (!everyNumber.value) return "Choose a whole number, 1 or more, for the days, weeks, or months between repeats.";
    if (!isRepeatWithinLimit({ every: everyNumber.value, unit: unit.value })) {
      const max = { days: 3650, weeks: 521, months: 120 }[unit.value];
      return "A chore can repeat at most every 10 years. Choose " + max.toLocaleString("en-US") + " " + unit.value + " or fewer.";
    }
  }
  if (props.editing || yearly.value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue.value)) return "Choose when the chore is first due.";
  if (!isCalendarDate(firstDue.value)) return "Choose a real calendar date for when the chore is first due.";
  return null;
});

function step(delta: number) {
  every.value = Math.max(1, (everyNumber.value || 1) + delta);
}

function onUnitKeydown(event: KeyboardEvent, index: number) {
  let next: number;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = (index + 1) % units.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = (index - 1 + units.length) % units.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = units.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  unit.value = units[next].unit;
  const group = (event.currentTarget as HTMLElement).parentElement;
  group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
}

function onDialogKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    if (!props.saving) emit("cancel");
    return;
  }
  if (event.key !== "Tab" || !dialog.value) return;
  const focusable = Array.from(
    dialog.value.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href]")
  ).filter((el) => !el.matches(":disabled") && el.tabIndex >= 0);
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (active === dialog.value) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && (active === first || active === heading.value)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

function onImportanceKeydown(event: KeyboardEvent, index: number) {
  let next: number;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = (index + 1) % importanceChoices.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = (index - 1 + importanceChoices.length) % importanceChoices.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = importanceChoices.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  if (props.saving) return;
  chooseImportance(importanceChoices[next].value);
  const group = (event.currentTarget as HTMLElement).parentElement;
  group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
}

function submit() {
  triedSave.value = true;
  if (problem.value || props.saving || !isChoreImportance(importance.value)) return;
  const repeat: ChoreRepeat = yearly.value
    ? { unit: "year", month: Number(yearMonth.value), day: Number(yearDay.value) }
    : { every: everyNumber.value, unit: unit.value };
  if (props.editing) {
    // Leave importance alone unless the owner changed it or explicitly chose a value
    // for a chore saved with another importance. This keeps changes saved elsewhere.
    const saveImportance =
      importanceChosen.value &&
      (importance.value !== initialImportance || !isChoreImportance(props.editing.importance));
    emit("edit", {
      title: title.value.trim(),
      repeat,
      editedOn: localToday(),
      ...(saveImportance ? { importance: importance.value } : {}),
    });
    return;
  }
  emit("save", {
    title: title.value.trim(),
    repeat,
    ...(yearly.value ? { addedOn: localToday() } : { firstDueDate: firstDue.value }),
    ...(notes.value ? { notes: notes.value } : {}),
    ...(importanceChosen.value ? { importance: importance.value } : {}),
  });
}
</script>

<template>
  <div ref="dialog" class="fullscreen-form" :data-testid="editing ? 'edit-chore-form' : 'add-chore-form'" role="dialog" aria-modal="true" :aria-label="editing ? 'Edit chore' : 'Add a chore'" tabindex="-1" @keydown="onDialogKeydown">
    <div class="nav">
      <button type="button" class="cancel" :data-testid="editing ? 'cancel-edit' : 'cancel-add'" :disabled="saving" @click="emit('cancel')">Cancel</button>
      <div class="brand">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="13" r="7.5" fill="#1b5ba3" />
          <circle cx="19" cy="6" r="3.5" fill="#7aaae0" />
          <circle cx="20" cy="16" r="2.5" fill="#b8d4f2" />
        </svg>
        bubbles
      </div>
    </div>

    <form class="form" @submit.prevent="submit">
      <h2 ref="heading" tabindex="-1">{{ editing ? "Edit chore" : "Add a chore" }}</h2>

      <div class="field">
        <label class="flabel" for="chore-title">Title</label>
        <input
          id="chore-title"
          v-model="title"
          data-testid="chore-title"
          class="input"
          type="text"
          autocomplete="off"
          placeholder="What needs doing?"
        />
      </div>

      <div class="field">
        <div id="repeat-kind-label" class="flabel">Repeats</div>
        <div class="segments kind" role="radiogroup" aria-labelledby="repeat-kind-label">
          <button
            type="button"
            role="radio"
            :aria-checked="!yearly"
            :tabindex="yearly ? -1 : 0"
            data-testid="repeat-kind-interval"
            :class="{ active: !yearly }"
            @click="chooseKind(false)"
            @keydown="onKindKeydown"
          >
            Every so often
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="yearly"
            :tabindex="yearly ? 0 : -1"
            data-testid="repeat-kind-year"
            :class="{ active: yearly }"
            @click="chooseKind(true)"
            @keydown="onKindKeydown"
          >
            At a time of year
          </button>
        </div>
      </div>

      <!-- BUB-88, BUB-89: a month and day for a chore that repeats every year -->
      <div v-if="yearly" class="field">
        <div class="flabel">Time of year</div>
        <div class="repeatline yearline">
          <select id="year-month" v-model.number="yearMonth" data-testid="year-month" class="input" aria-label="Month">
            <option v-for="(name, index) in MONTH_NAMES" :key="name" :value="index + 1">{{ name }}</option>
          </select>
          <select id="year-day" v-model.number="yearDay" data-testid="year-day" class="input day" aria-label="Day">
            <option v-for="d in dayChoices" :key="d" :value="d">{{ d }}</option>
          </select>
        </div>
        <p class="help">Next due at this date each year, even if it was done early or late. The bubble grows across the year leading up to that date.</p>
      </div>

      <div v-else class="field">
        <label class="flabel" for="repeat-every">Repeat every</label>
        <div class="number">
          <button type="button" class="step" data-testid="repeat-minus" aria-label="Fewer" @click="step(-1)">−</button>
          <input
            id="repeat-every"
            v-model.number="every"
            data-testid="repeat-every"
            class="every-input"
            type="number"
            inputmode="numeric"
            min="1"
            step="1"
          />
          <button type="button" class="step" data-testid="repeat-plus" aria-label="More" @click="step(1)">+</button>
        </div>
        <div class="segments" role="radiogroup" aria-label="Repeat unit">
          <button
            v-for="(u, index) in units"
            :key="u.unit"
            type="button"
            role="radio"
            :aria-checked="unit === u.unit"
            :tabindex="unit === u.unit ? 0 : -1"
            :data-testid="`repeat-unit-${u.unit}`"
            :class="{ active: unit === u.unit }"
            @click="unit = u.unit"
            @keydown="onUnitKeydown($event, index)"
          >
            {{ u.label }}
          </button>
        </div>
      </div>

      <div v-if="!editing && !yearly" class="field">
        <label class="flabel" for="first-due">First due</label>
        <input id="first-due" v-model="firstDue" data-testid="first-due" class="input" type="date" />
        <p class="help">
          The chore is first due on this date. Until it is first done, its bubble grows over the
          {{ intervalText }} ending on that date.
        </p>
      </div>

      <!-- BUB-29, BUB-82, BUB-83, BUB-84: optional importance -->
      <div class="field">
        <div id="chore-importance-label" class="flabel importance-label">
          <span>Importance</span> <span class="optional">Optional</span>
        </div>
        <div class="choice" role="radiogroup" aria-label="Importance" aria-describedby="chore-importance-help">
          <button
            v-for="(choice, index) in importanceChoices"
            :key="choice.value"
            type="button"
            role="radio"
            :aria-checked="importance === choice.value"
            :tabindex="importance === choice.value ? 0 : -1"
            :data-testid="'importance-' + choice.label.toLowerCase()"
            :class="{ active: importance === choice.value }"
            :disabled="saving"
            @click="chooseImportance(choice.value)"
            @keydown="onImportanceKeydown($event, index)"
          >
            {{ choice.label }}
          </button>
        </div>
        <p id="chore-importance-help" class="help">
          Normal is the default. Low makes the bubble grow more slowly. High makes it grow faster.
        </p>
      </div>

      <!-- BUB-21: optional notes -->
      <div v-if="!editing" class="field">
        <label class="flabel notes-label" for="chore-notes">
          <span>Notes / how-to</span> <span class="optional">Optional</span>
        </label>
        <textarea
          id="chore-notes"
          v-model="notes"
          data-testid="chore-notes"
          class="input textarea"
          rows="5"
          :readonly="saving"
        />
      </div>

      <p v-if="triedSave && problem" class="problem" role="alert">{{ problem }}</p>
      <p v-else-if="error" class="problem" role="alert">{{ error }}</p>

      <div class="bottom">
        <button ref="saveButton" type="submit" class="primary" :data-testid="editing ? 'save-edit' : 'save-chore'" :disabled="saving">
          {{ editing ? (saving ? "Saving…" : "Save changes") : (saving ? "Adding…" : "Add chore") }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.fullscreen-form {
  position: fixed;
  inset: 0;
  z-index: 20;
  overflow-y: auto;
  background: radial-gradient(ellipse at 50% 42%, #fafcff 0%, #eef3fa 65%, #e3ebf6 100%);
  color: #122c4a;
  display: flex;
  flex-direction: column;
  align-items: center;
}
/* The fixed screen ignores the padding on #app, so apply the same insets here. */
@media (display-mode: standalone) {
  .fullscreen-form {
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
.nav,
.form {
  width: 100%;
  max-width: 375px;
}
.nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 18px 0;
  font-size: 15px;
  font-weight: 700;
  color: #1b5ba3;
}
.cancel {
  min-width: 44px;
  min-height: 44px;
  text-align: left;
  border: 0;
  background: none;
  color: #1b5ba3;
  font: inherit;
  font-weight: 700;
  padding: 6px 0;
  cursor: pointer;
}
.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 800;
}
.form {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 8px 22px 22px;
}
h2 {
  font-size: 30px;
  line-height: 1.15;
  letter-spacing: -0.035em;
  font-weight: 800;
  margin: 8px 0 22px;
}
.field {
  margin-bottom: 18px;
}
.flabel {
  display: block;
  font-size: 14px;
  font-weight: 750;
  margin-bottom: 8px;
}
.input {
  width: 100%;
  min-height: 52px;
  border: 1.5px solid #c9dbf0;
  background: #fff;
  border-radius: 14px;
  padding: 13px 15px;
  font-size: 16px;
  font-weight: 600;
  color: #122c4a;
  font-family: inherit;
}
.input::placeholder {
  color: #8aa0b8;
  font-weight: 500;
}
.number {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  border: 1.5px solid #c9dbf0;
  background: #fff;
  border-radius: 14px;
  padding: 0 7px;
}
.cancel:disabled {
  opacity: 0.5;
  cursor: default;
}
h2:focus {
  outline: none;
}
.step {
  flex: none;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 10px;
  background: #e7f0fa;
  color: #1b5ba3;
  font-size: 22px;
  cursor: pointer;
}
.every-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  border: 0;
  background: transparent;
  text-align: center;
  font-family: inherit;
  font-size: 19px;
  font-weight: 750;
  color: #122c4a;
  -moz-appearance: textfield;
  appearance: textfield;
}
.every-input::-webkit-outer-spin-button,
.every-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.segments {
  display: flex;
  background: #dce7f4;
  padding: 4px;
  border-radius: 14px;
  margin-top: 10px;
  gap: 3px;
}
.segments button {
  flex: 1;
  min-width: 44px;
  min-height: 44px;
  border: 0;
  background: transparent;
  text-align: center;
  padding: 10px 0;
  border-radius: 11px;
  font-family: inherit;
  font-size: 14px;
  font-weight: 650;
  color: #45607d;
  cursor: pointer;
}
.segments button.active {
  background: #fff;
  color: #144b8f;
  font-weight: 800;
  box-shadow: 0 1px 4px #173d5520;
}
.segments.kind {
  margin-top: 0;
}
.yearline {
  display: flex;
  gap: 10px;
}
.yearline .day {
  flex: 0 0 96px;
}
.help {
  font-size: 12.5px;
  line-height: 1.45;
  color: #45607d;
  margin-top: 8px;
}
.problem {
  font-size: 13px;
  font-weight: 600;
  color: #9e1f1f;
}
.bottom {
  margin-top: auto;
  padding-top: 24px;
}
.primary {
  width: 100%;
  height: 54px;
  border: 0;
  border-radius: 17px;
  background: #1b5ba3;
  color: #fff;
  font-size: 16px;
  font-weight: 750;
  font-family: inherit;
  cursor: pointer;
}
.primary:disabled {
  opacity: 0.7;
}
.importance-label {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.choice {
  display: flex;
  gap: 8px;
}
.choice button {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  text-align: center;
  padding: 12px 4px;
  border-radius: 14px;
  background: #fff;
  border: 1.5px solid #c9dbf0;
  font-family: inherit;
  font-weight: 750;
  font-size: 14px;
  color: #45607d;
  cursor: pointer;
}
.choice button.active {
  background: #1b5ba3;
  border-color: #1b5ba3;
  color: #fff;
}
.choice button:focus-visible {
  outline: 3px solid #1b5ba3;
  outline-offset: 2px;
}
.notes-label {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.optional {
  font-size: 12px;
  font-weight: 600;
  color: #627d99;
}
.textarea {
  display: block;
  min-height: 120px;
  font-weight: 500;
  line-height: 1.5;
  resize: vertical;
}
</style>
