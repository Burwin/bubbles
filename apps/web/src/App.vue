<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { formatIsoDate, parseIsoDate, scoreItems } from "@bubbles/core";
import {
  homeMaintenanceAdapter,
  type HomeMaintenanceChore,
} from "@bubbles/adapter-home-maintenance";
import { BubbleView, BUBBLE_THEME, ChoreDetails } from "@bubbles/view";
import AddChoreForm, { type ChoreEdit, type NewChore } from "./AddChoreForm.vue";
import EditNotesForm from "./EditNotesForm.vue";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize(config: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }): void;
          renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
        };
      };
    };
  }
}

const loading = ref(true);
const authenticated = ref(false);
const email = ref<string | null>(null);
const googleClientId = ref("");
const allowDevAuth = ref(false);
const authError = ref<string | null>(null);
const chores = ref<HomeMaintenanceChore[]>([]);
const googleBtnEl = ref<HTMLElement | null>(null);
interface AddChoreSession {
  readonly id: string;
}
const addingChore = ref(false);
const savingChore = ref(false);
const addChoreError = ref<string | null>(null);
const addChoreSession = ref<AddChoreSession | null>(null);
const addButton = ref<HTMLButtonElement | null>(null);

function openAddChore() {
  if (addingChore.value) return;
  // One ID for this form, so retrying a save cannot create a duplicate chore.
  addChoreSession.value = { id: `chore-${crypto.randomUUID()}` };
  savingChore.value = false;
  addChoreError.value = null;
  addingChore.value = true;
}

watch(addingChore, async (open) => {
  if (open) return;
  await nextTick();
  if (!addingChore.value && authenticated.value) {
    addButton.value?.focus();
  }
}, { flush: "post" });

const selectedId = ref<string | null>(null);
// Where the main view was scrolled, and which chore opened the details, so going back
// returns to the same place and puts focus back on that chore.
let returnScrollY = 0;
let returnFocusId: string | null = null;

function openDetails(id: string) {
  returnToNotes.value = false;
  returnToChoreEdit.value = false;
  returnScrollY = window.scrollY;
  returnFocusId = id;
  selectedId.value = id;
}

async function closeDetails() {
  const id = returnFocusId;
  const y = returnScrollY;
  selectedId.value = null;
  await nextTick();
  if (id) {
    const origin = document.querySelector<HTMLElement>(
      `[data-testid="bubble"][data-id="${id.replace(/["\\]/g, "\\$&")}"], [data-testid="list-item"][data-id="${id.replace(/["\\]/g, "\\$&")}"]`
    );
    origin?.focus({ preventScroll: true });
  }
  window.scrollTo(0, y);
}
const selectedItem = computed(() => weightedItems.value.find((item) => item.id === selectedId.value) ?? null);

const weightedItems = computed(() => {
  const items = homeMaintenanceAdapter.toBubbleItems(chores.value);
  return scoreItems(items, new Date());
});

async function loadChores() {
  const res = await fetch("/api/chores", { credentials: "include" });
  if (!res.ok) {
    authenticated.value = false;
    return;
  }
  const data = await res.json();
  chores.value = data.chores ?? [];
}

async function handleGoogleCredential(idToken: string) {
  authError.value = null;
  const res = await fetch("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    authError.value = body.error || "Sign-in refused.";
    return;
  }
  const user = await res.json();
  authenticated.value = true;
  email.value = user.email;
  await loadChores();
}

async function devSignIn() {
  authError.value = null;
  const res = await fetch("/api/auth/dev", {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    authError.value = "Local dev sign-in is disabled.";
    return;
  }
  const user = await res.json();
  authenticated.value = true;
  email.value = user.email;
  await loadChores();
}

function mergeSavedChore(saved: HomeMaintenanceChore) {
  const index = chores.value.findIndex((c) => c.id === saved.id);
  if (index >= 0) {
    chores.value = chores.value.map((c, i) => (i === index ? saved : c));
  } else {
    chores.value = [...chores.value, saved];
  }
}

// H-348: save a new chore on the server (BUB-4), then show it on the main view.
async function saveNewChore(chore: NewChore) {
  const session = addChoreSession.value;
  if (!session || !addingChore.value || savingChore.value) return;
  const isCurrent = () => addingChore.value && addChoreSession.value === session;
  savingChore.value = true;
  addChoreError.value = null;
  try {
    const res = await fetch(`/api/chores/${encodeURIComponent(session.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ ...chore, lastDoneDate: null, notes: chore.notes ?? "" }),
    });
    if (res.status === 401) {
      if (isCurrent()) {
        addingChore.value = false;
        authenticated.value = false;
        email.value = null;
        chores.value = [];
        setTimeout(initGoogleButton, 0);
      }
      return;
    }
    if (!res.ok) {
      if (isCurrent()) addChoreError.value = "The chore could not be saved. Try again.";
      return;
    }
    const data = (await res.json()) as { chore: HomeMaintenanceChore };
    mergeSavedChore(data.chore);
    if (isCurrent()) addingChore.value = false;
  } catch {
    if (isCurrent()) addChoreError.value = "The chore could not be saved. Try again.";
  } finally {
    if (addChoreSession.value === session) savingChore.value = false;
  }
}

function cancelAddChore() {
  if (savingChore.value) return;
  addingChore.value = false;
  addChoreError.value = null;
}


const doneError = ref<string | null>(null);
const detailsDoneError = ref<{ id: string; visit: number; message: string } | null>(null);
const savingDone = new Set<string>();
const savingDoneIds = ref<string[]>([]);
let detailsVisit = 0;
let doneSession = 0;

watch(authenticated, (signedIn) => {
  if (!signedIn) {
    doneSession++;
    detailsVisit++;
    doneError.value = null;
    detailsDoneError.value = null;
  }
}, { flush: "sync" });

function localToday(): string {
  return formatIsoDate(parseIsoDate(new Date()));
}

// Update only the completion date in the current local chore, keeping any newer notes.
// Update the completion date, and for a fixed-time-of-year chore its next due date,
// keeping any newer notes.
function setLastDone(id: string, lastDoneDate: string | null, saved?: HomeMaintenanceChore) {
  chores.value = chores.value.map((c) => {
    if (c.id !== id) return c;
    const next = { ...c, lastDoneDate };
    if (saved && "scheduledDueDate" in saved) next.scheduledDueDate = saved.scheduledDueDate;
    return next;
  });
}

// H-351: holding a bubble or list chore for 1 second marks it done and saves that day (BUB-4, BUB-51, BUB-70).
async function markDone(id: string) {
  if (!authenticated.value || addingChore.value || selectedItem.value || editingNotes.value) return;
  await saveCompletion(id);
}

// BUB-56, BUB-81: a single tap marks the chore done; go back to the main view once it is saved.
async function markDoneFromDetails() {
  const id = selectedId.value;
  if (!id || !authenticated.value || addingChore.value || !selectedItem.value || editingNotes.value || editingChore.value) return;
  const visit = detailsVisit;
  const saved = await saveCompletion(id, visit);
  if (saved && visit === detailsVisit && selectedId.value === id) {
    startDetailsTapGuard();
    await closeDetails();
  }
}

// A quick second tap after Mark done shouldn't activate the main view underneath it.
let removeDetailsTapGuard: (() => void) | null = null;
function startDetailsTapGuard() {
  removeDetailsTapGuard?.();
  let suppressed = false;
  let expired = false;
  let timer: ReturnType<typeof setTimeout>;
  const types = ["pointerdown", "pointerup", "click"];
  const remove = () => {
    clearTimeout(timer);
    for (const type of types) window.removeEventListener(type, guard, true);
    if (removeDetailsTapGuard === remove) removeDetailsTapGuard = null;
  };
  function guard(e: Event) {
    if (e.type === "pointerdown") {
      if (expired) {
        remove();
        return;
      }
      suppressed = true;
      e.stopPropagation();
      return;
    }
    if (e.type === "click") {
      const click = e as MouseEvent;
      if (click.detail !== 0 && (!expired || suppressed)) {
        e.preventDefault();
        e.stopPropagation();
      }
      suppressed = false;
      if (expired) remove();
      return;
    }
    if (suppressed) e.stopPropagation();
  }
  for (const type of types) window.addEventListener(type, guard, true);
  timer = setTimeout(() => {
    expired = true;
    if (!suppressed) {
      remove();
    } else {
      // The second press began during the guard; also catch its click if it follows.
      timer = setTimeout(remove, 1000);
    }
  }, 500);
  removeDetailsTapGuard = remove;
}
onBeforeUnmount(() => removeDetailsTapGuard?.());

const visibleDetailsDoneError = computed(() =>
  detailsDoneError.value && detailsDoneError.value.id === selectedId.value && detailsDoneError.value.visit === detailsVisit
    ? detailsDoneError.value.message
    : null
);

async function saveCompletion(id: string, details?: number): Promise<boolean> {
  const chore = chores.value.find((c) => c.id === id);
  if (!chore || savingDone.has(id)) return false;
  const previous = chore.lastDoneDate ?? null;
  const lastDoneDate = localToday();
  const session = doneSession;
  if (undoing.value) return false;
  const completion = ++completionCount;
  const fromDetails = details !== undefined;
  savingDone.add(id);
  savingDoneIds.value = [...savingDone];
  doneError.value = null;
  detailsDoneError.value = null;
  undoError.value = null;
  // Details keep showing the chore as it was until the completion is saved.
  if (!fromDetails) setLastDone(id, lastDoneDate);
  const fail = () => {
    const message = "The chore could not be saved as done. It is back as it was.";
    if (fromDetails) {
      if (details === detailsVisit && selectedId.value === id) {
        detailsDoneError.value = { id, visit: details, message };
      } else {
        doneError.value = message;
      }
      return;
    }
    setLastDone(id, previous);
    doneError.value = message;
  };
  try {
    const res = await fetch("/api/chores/" + encodeURIComponent(id) + "/done", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ lastDoneDate }),
    });
    if (session !== doneSession || !authenticated.value) return false;
    if (res.status === 401) {
      editingNotes.value = null;
      authenticated.value = false;
      email.value = null;
      chores.value = [];
      selectedId.value = null;
      setTimeout(initGoogleButton, 0);
      return false;
    }
    if (!res.ok) {
      fail();
      return false;
    }
    const data = (await res.json()) as { chore: HomeMaintenanceChore };
    if (session !== doneSession || !authenticated.value) return false;
    setLastDone(id, data.chore.lastDoneDate, data.chore);
    // BUB-78: a saved completion ends the Undo for the previous one, unless a later completion was already saved.
    if (completion > latestSavedCompletion) {
      latestSavedCompletion = completion;
      offerUndo(id, previous);
    }
    return true;
  } catch {
    if (session === doneSession && authenticated.value) fail();
    return false;
  } finally {
    savingDone.delete(id);
    savingDoneIds.value = [...savingDone];
  }
}

const UNDO_MS = 6000;
interface UndoOffer {
  id: string;
  previousLastDone: string | null;
  completion: number;
}
const undoOffer = ref<UndoOffer | null>(null);
const undoError = ref<string | null>(null);
const undoing = ref(false);
let undoTimer: ReturnType<typeof setTimeout> | undefined;
let completionCount = 0;
let latestSavedCompletion = 0;

function clearUndo() {
  if (undoTimer !== undefined) clearTimeout(undoTimer);
  undoTimer = undefined;
  undoOffer.value = null;
}

// BUB-78: Undo is offered for 6 seconds, counted from when the chore was marked done.
function offerUndo(id: string, previousLastDone: string | null) {
  clearUndo();
  undoOffer.value = { id, previousLastDone, completion: completionCount };
  undoTimer = setTimeout(clearUndo, UNDO_MS);
}

// BUB-77: Undo shows only at the bottom of the main view.
const undoVisible = computed(
  () =>
    undoOffer.value !== null &&
    authenticated.value &&
    !loading.value &&
    !addingChore.value &&
    !selectedId.value &&
    !editingNotes.value
);

// BUB-79, BUB-80: put back only when the chore was last done, keeping every other change.
async function undoDone() {
  const offer = undoOffer.value;
  if (!offer || undoing.value) return;
  const session = doneSession;
  undoing.value = true;
  undoError.value = null;
  clearUndo();
  try {
    const res = await fetch("/api/chores/" + encodeURIComponent(offer.id) + "/undo", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ lastDoneDate: offer.previousLastDone }),
    });
    if (session !== doneSession || !authenticated.value) return;
    if (res.status === 401) {
      editingNotes.value = null;
      authenticated.value = false;
      email.value = null;
      chores.value = [];
      selectedId.value = null;
      setTimeout(initGoogleButton, 0);
      return;
    }
    if (!res.ok) {
      undoError.value = "The chore could not be undone. It is still marked done.";
      return;
    }
    const data = (await res.json()) as { chore: HomeMaintenanceChore };
    if (session !== doneSession || !authenticated.value) return;
    setLastDone(offer.id, data.chore.lastDoneDate ?? null, data.chore);
  } catch {
    if (session === doneSession && authenticated.value) {
      undoError.value = "The chore could not be undone. It is still marked done.";
    }
  } finally {
    undoing.value = false;
  }
}

watch(authenticated, (signedIn) => {
  if (!signedIn) {
    clearUndo();
    undoError.value = null;
  }
}, { flush: "sync" });

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
  authenticated.value = false;
  email.value = null;
  chores.value = [];
  selectedId.value = null;
  setTimeout(initGoogleButton, 50);
}

const editingNotes = ref<{ id: string; title: string; notes: string } | null>(null);
const savingNotes = ref(false);
const notesError = ref<string | null>(null);
const returnToNotes = ref(false);
const notesScrollTop = ref(0);

// BUB-67: start from the full saved notes, including lines the details don't display.
function openNotesEditor(scrollTop: number) {
  const chore = chores.value.find((c) => c.id === selectedId.value);
  if (!chore) return;
  notesScrollTop.value = scrollTop;
  notesError.value = null;
  savingNotes.value = false;
  editingNotes.value = { id: chore.id, title: chore.title, notes: chore.notes ?? "" };
}

function closeNotesEditor() {
  returnToChoreEdit.value = false;
  returnToNotes.value = true;
  editingNotes.value = null;
  savingNotes.value = false;
  notesError.value = null;
}

// BUB-68: discard the unsaved notes.
function cancelNotesEditor() {
  if (!savingNotes.value) closeNotesEditor();
}

// BUB-24: save only this chore's notes.
async function saveNotes(notes: string) {
  const session = editingNotes.value;
  if (!session || savingNotes.value) return;
  savingNotes.value = true;
  notesError.value = null;
  try {
    const res = await fetch("/api/chores/" + encodeURIComponent(session.id) + "/notes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ notes }),
    });
    if (editingNotes.value !== session) return;
    if (res.status === 401) {
      editingNotes.value = null;
      selectedId.value = null;
      authenticated.value = false;
      email.value = null;
      chores.value = [];
      setTimeout(initGoogleButton, 0);
      return;
    }
    if (!res.ok) {
      notesError.value = "The notes could not be saved. Try again.";
      return;
    }
    const data = await res.json();
    if (editingNotes.value !== session) return;
    chores.value = chores.value.map((c) =>
      c.id === session.id ? { ...c, notes: data.chore.notes } : c
    );
    closeNotesEditor();
  } catch {
    if (editingNotes.value === session) {
      notesError.value = "The notes could not be saved. Try again.";
    }
  } finally {
    if (editingNotes.value === session) savingNotes.value = false;
  }
}

watch(authenticated, (signedIn) => {
  if (!signedIn) {
    editingNotes.value = null;
    savingNotes.value = false;
    notesError.value = null;
  }
}, { flush: "sync" });

const editingChore = ref<(ChoreEdit & { id: string }) | null>(null);
const savingEdit = ref(false);
const editError = ref<string | null>(null);
const returnToChoreEdit = ref(false);

// BUB-74, BUB-75: edit the selected chore, starting from its saved title and repeat.
function openChoreEditor(scrollTop: number) {
  const chore = chores.value.find((c) => c.id === selectedId.value);
  if (!chore) return;
  notesScrollTop.value = scrollTop;
  editError.value = null;
  savingEdit.value = false;
  editingChore.value = {
    id: chore.id,
    title: chore.title,
    repeat: { ...chore.repeat },
    ...(chore.importance !== undefined ? { importance: chore.importance } : {}),
  };
}

function closeChoreEditor() {
  returnToNotes.value = false;
  returnToChoreEdit.value = true;
  editingChore.value = null;
  savingEdit.value = false;
  editError.value = null;
}

// BUB-76: discard the unsaved title and repeat.
function cancelChoreEditor() {
  if (!savingEdit.value) closeChoreEditor();
}

// BUB-22, BUB-23, BUB-31: save only this chore's title, repeat, and changed importance.
async function saveChoreEdit(changes: ChoreEdit) {
  const session = editingChore.value;
  if (!session || savingEdit.value) return;
  savingEdit.value = true;
  editError.value = null;
  try {
    const res = await fetch("/api/chores/" + encodeURIComponent(session.id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        title: changes.title,
        repeat: changes.repeat,
        ...(changes.editedOn ? { editedOn: changes.editedOn } : {}),
        ...(changes.importance !== undefined ? { importance: changes.importance } : {}),
      }),
    });
    if (editingChore.value !== session) return;
    if (res.status === 401) {
      editingChore.value = null;
      selectedId.value = null;
      authenticated.value = false;
      email.value = null;
      chores.value = [];
      setTimeout(initGoogleButton, 0);
      return;
    }
    if (!res.ok) {
      editError.value = "The chore could not be saved. Try again.";
      return;
    }
    const data = (await res.json()) as { chore: HomeMaintenanceChore };
    if (editingChore.value !== session) return;
    const { title, repeat, firstDueDate, scheduledDueDate } = data.chore;
    chores.value = chores.value.map((c) => {
      if (c.id !== session.id) return c;
      const next = {
        ...c,
        title,
        repeat,
        firstDueDate,
        ...(changes.importance !== undefined ? { importance: data.chore.importance } : {}),
      };
      if (scheduledDueDate) next.scheduledDueDate = scheduledDueDate;
      else delete next.scheduledDueDate;
      return next;
    });
    closeChoreEditor();
  } catch {
    if (editingChore.value === session) {
      editError.value = "The chore could not be saved. Try again.";
    }
  } finally {
    if (editingChore.value === session) savingEdit.value = false;
  }
}

watch(authenticated, (signedIn) => {
  if (!signedIn) {
    editingChore.value = null;
    savingEdit.value = false;
    editError.value = null;
  }
}, { flush: "sync" });

// A completion from details only closes the details screen it was started on.
watch([selectedId, editingNotes, editingChore], () => {
  detailsVisit++;
  detailsDoneError.value = null;
}, { flush: "sync" });

function initGoogleButton() {
  if (!googleClientId.value || !googleBtnEl.value) return;
  const render = () => {
    if (!window.google?.accounts?.id || !googleBtnEl.value) return;
    window.google.accounts.id.initialize({
      client_id: googleClientId.value,
      callback: (resp) => {
        if (resp.credential) void handleGoogleCredential(resp.credential);
      },
    });
    window.google.accounts.id.renderButton(googleBtnEl.value, {
      theme: "outline",
      size: "large",
      shape: "pill",
      width: 280,
    });
  };
  if (window.google?.accounts?.id) {
    render();
    return;
  }
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  script.onload = render;
  document.head.appendChild(script);
}

onMounted(async () => {
  try {
    const res = await fetch("/api/auth/me", { credentials: "include" });
    const data = await res.json();
    googleClientId.value = data.googleClientId || "";
    allowDevAuth.value = Boolean(data.allowDevAuth);
    if (data.authenticated) {
      authenticated.value = true;
      email.value = data.email;
      await loadChores();
    } else if (allowDevAuth.value && new URLSearchParams(window.location.search).get("devAuth") === "1") {
      await devSignIn();
    }
  } finally {
    loading.value = false;
    if (!authenticated.value) {
      setTimeout(initGoogleButton, 0);
    }
  }
});
</script>

<template>
  <main class="shell" :style="{ background: BUBBLE_THEME.coolBackground, color: BUBBLE_THEME.textPrimary }">
    <div v-if="loading" class="center-card">
      <div class="brand-lg">bubbles</div>
      <p class="muted">Loading…</p>
    </div>

    <div v-else-if="!authenticated" class="center-card" data-testid="signin-screen">
      <div class="brand-row">
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="13" r="7.5" fill="#1b5ba3" />
          <circle cx="19" cy="6" r="3.5" fill="#7aaae0" />
          <circle cx="20" cy="16" r="2.5" fill="#b8d4f2" />
        </svg>
        <span class="brand-lg">bubbles</span>
      </div>
      <h1>Sign in to see your chores</h1>
      <p class="muted">Only the owner's Google account can access this bubbles app.</p>

      <div ref="googleBtnEl" class="google-btn-slot"></div>

      <button v-if="allowDevAuth" type="button" class="dev-btn" @click="devSignIn">
        Continue as owner (local dev)
      </button>

      <p v-if="authError" class="error-box" role="alert">{{ authError }}</p>
    </div>

    <AddChoreForm
      v-else-if="addingChore"
      :key="addChoreSession?.id"
      :saving="savingChore"
      :error="addChoreError"
      @save="saveNewChore"
      @cancel="cancelAddChore"
    />

    <EditNotesForm
      v-else-if="editingNotes && selectedItem"
      :title="editingNotes.title"
      :notes="editingNotes.notes"
      :saving="savingNotes"
      :error="notesError"
      @save="saveNotes"
      @cancel="cancelNotesEditor"
    />

    <AddChoreForm
      v-else-if="editingChore && selectedItem"
      :editing="{ title: editingChore.title, repeat: editingChore.repeat, importance: editingChore.importance }"
      :saving="savingEdit"
      :error="editError"
      @edit="saveChoreEdit"
      @cancel="cancelChoreEditor"
    />

    <ChoreDetails
      v-else-if="selectedItem"
      :item="selectedItem"
      editable-notes
      editable-chore
      completable
      :completing="savingDoneIds.includes(selectedItem.id) || undoing"
      :completion-error="visibleDetailsDoneError"
      :return-to-notes="returnToNotes"
      :return-to-chore-edit="returnToChoreEdit"
      :initial-scroll-top="notesScrollTop"
      @back="closeDetails"
      @edit-notes="openNotesEditor"
      @edit-chore="openChoreEditor"
      @complete="markDoneFromDetails"
    />

    <div v-else class="app-screen" :class="{ 'with-undo': undoVisible }" data-testid="main-screen">
      <header class="head">
        <div>
          <div class="brand">
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10" cy="13" r="7.5" fill="#1b5ba3" />
              <circle cx="19" cy="6" r="3.5" fill="#7aaae0" />
              <circle cx="20" cy="16" r="2.5" fill="#b8d4f2" />
            </svg>
            bubbles
          </div>
          <h1>Home maintenance</h1>
          <button type="button" class="signout-btn" @click="signOut" title="Sign out">
            Sign out
          </button>
        </div>
        <div class="head-actions">
          <button
            type="button"
            class="add-btn"
            data-testid="add-chore-button"
            aria-label="Add a chore"
            title="Add a chore"
            ref="addButton"
            @click="openAddChore"
          >
            +
          </button>
        </div>
      </header>

      <BubbleView :items="weightedItems" :width="375" :height="540" @select="openDetails" @complete="markDone" />
    </div>

    <div v-if="undoVisible" class="undo-toast" style="position: fixed; bottom: calc(22px + env(safe-area-inset-bottom, 0px))" data-undo-toast data-testid="undo-toast" role="status">
      <span>Done</span>
      <button type="button" class="undo-btn" data-testid="undo-button" :disabled="undoing" @click="undoDone">Undo</button>
    </div>
    <p v-if="doneError && authenticated" class="done-error" role="alert">{{ doneError }}</p>
    <p v-else-if="undoError && authenticated" class="done-error" role="alert">{{ undoError }}</p>
  </main>
</template>

<style>
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
html,
body {
  min-height: 100%;
  background: #e8eff8;
  font-family: "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
}
</style>

<style scoped>
.shell {
  min-height: 100vh;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.app-screen {
  width: 100%;
  max-width: 375px;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 20px 16px 8px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 800;
  color: #1b5ba3;
  letter-spacing: -0.01em;
  margin-bottom: 2px;
}
h1 {
  white-space: nowrap;
  font-size: 26px;
  line-height: 1.12;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #122c4a;
}
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.add-btn {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 50%;
  background: #1b5ba3;
  color: #fff;
  font-size: 28px;
  font-weight: 500;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 5px 14px #1b5ba330;
  cursor: pointer;
}
.signout-btn {
  margin-top: 6px;
  min-width: 44px;
  min-height: 44px;
  white-space: nowrap;
  border: 1px solid #c9dbf0;
  background: rgba(255, 255, 255, 0.8);
  color: #1b5ba3;
  font-weight: 700;
  font-size: 12.5px;
  padding: 7px 10px;
  border-radius: 999px;
  cursor: pointer;
}
.center-card {
  margin: auto;
  width: min(335px, 92vw);
  background: rgba(255, 255, 255, 0.86);
  border: 1px solid #d5e2f1;
  border-radius: 24px;
  padding: 32px 24px;
  text-align: center;
  box-shadow: 0 10px 28px rgba(20, 68, 125, 0.08);
}
.brand-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 14px;
}
.brand-lg {
  font-size: 20px;
  font-weight: 800;
  color: #1b5ba3;
}
.center-card h1 {
  font-size: 22px;
  margin-bottom: 8px;
}
.muted {
  font-size: 14px;
  color: #45607d;
  line-height: 1.45;
  margin-bottom: 20px;
}
.google-btn-slot {
  display: flex;
  justify-content: center;
  margin-bottom: 14px;
}
.dev-btn {
  width: 100%;
  height: 46px;
  border: none;
  border-radius: 14px;
  background: #1b5ba3;
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 700;
  cursor: pointer;
}
.app-screen.with-undo {
  padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px));
}
.undo-toast {
  position: fixed;
  left: 50%;
  bottom: calc(22px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  height: 48px;
  min-width: 210px;
  max-width: calc(100vw - 32px);
  border-radius: 30px;
  background: #12365f;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 0 8px 0 20px;
  font-size: 15px;
  font-weight: 750;
  box-shadow: 0 9px 24px #12365f40;
  z-index: 20;
}
.undo-btn {
  min-width: 44px;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: #c5ddf7;
  font: inherit;
  font-weight: 800;
  padding: 0 12px;
  cursor: pointer;
}
.undo-btn:disabled {
  opacity: 0.6;
}
.done-error {
  position: fixed;
  left: 50%;
  bottom: calc(22px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: min(339px, calc(100vw - 36px));
  padding: 10px 12px;
  border-radius: 12px;
  background: #fdecec;
  color: #9e1f1f;
  font-size: 13px;
  font-weight: 600;
  text-align: center;
  box-shadow: 0 9px 24px #12365f40;
  z-index: 20;
  pointer-events: none;
}
.error-box {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fdecec;
  color: #9e1f1f;
  font-size: 13px;
  font-weight: 600;
}
</style>
