<script setup lang="ts">
import { onMounted, ref, watch } from "vue";

// BUB-24, BUB-25, BUB-68: a full-screen form that changes only a chore's notes.
const props = defineProps<{ title: string; notes: string; saving?: boolean; error?: string | null }>();
const emit = defineEmits<{ save: [notes: string]; cancel: [] }>();

const draft = ref(props.notes);
const dialog = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const saveButton = ref<HTMLButtonElement | null>(null);

onMounted(() => {
  heading.value?.focus({ preventScroll: true });
});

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

function cancel() {
  if (!props.saving) emit("cancel");
}

function submit() {
  if (!props.saving) emit("save", draft.value);
}

function onDialogKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    cancel();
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
  } else if (event.shiftKey && (active === first || active === heading.value)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div
    ref="dialog"
    class="fullscreen-form"
    data-testid="edit-notes-form"
    role="dialog"
    aria-modal="true"
    aria-labelledby="edit-notes-heading"
    tabindex="-1"
    @keydown="onDialogKeydown"
  >
    <div class="nav">
      <button type="button" class="cancel" data-testid="cancel-notes" :disabled="saving" @click="cancel">Cancel</button>
    </div>
    <form class="form" @submit.prevent="submit">
      <h2 id="edit-notes-heading" ref="heading" tabindex="-1">Edit notes</h2>
      <p class="chore-title">{{ title }}</p>
      <div class="field">
        <label class="flabel" for="edit-chore-notes">
          <span>Notes / how-to</span> <span class="optional">Optional</span>
        </label>
        <textarea
          id="edit-chore-notes"
          v-model="draft"
          data-testid="edit-chore-notes"
          class="input"
          rows="12"
          :readonly="saving"
        />
      </div>
      <p v-if="error" class="problem" role="alert">{{ error }}</p>
      <div class="bottom">
        <button ref="saveButton" type="submit" class="primary" data-testid="save-notes" :disabled="saving">
          {{ saving ? "Saving…" : "Save changes" }}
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
  padding: 18px 18px 0;
}
.cancel {
  min-width: 44px;
  min-height: 44px;
  text-align: left;
  border: 0;
  background: none;
  color: #1b5ba3;
  font-family: inherit;
  font-size: 15px;
  font-weight: 700;
  padding: 6px 0;
  cursor: pointer;
}
.cancel:disabled {
  opacity: 0.5;
  cursor: default;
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
  margin: 8px 0;
}
h2:focus {
  outline: none;
}
.chore-title {
  margin: 0 0 22px;
  color: #45607d;
  overflow-wrap: anywhere;
}
.field {
  display: flex;
  flex: 1;
  flex-direction: column;
  margin-bottom: 18px;
}
.flabel {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  font-weight: 750;
  margin-bottom: 8px;
}
.optional {
  font-size: 12px;
  font-weight: 600;
  color: #627d99;
}
.input {
  display: block;
  flex: 1;
  width: 100%;
  min-height: 220px;
  border: 1.5px solid #c9dbf0;
  background: #fff;
  border-radius: 14px;
  padding: 13px 15px;
  font-family: inherit;
  font-size: 16px;
  font-weight: 500;
  line-height: 1.5;
  color: #122c4a;
  resize: vertical;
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
</style>
