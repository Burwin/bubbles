import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  docs: new Map<string, Record<string, any>>(),
  updates: [] as Record<string, any>[],
}));

vi.mock("@google-cloud/firestore", () => ({
  Firestore: class {
    collection() {
      return {
        limit() {
          return { get: async () => ({ empty: false }) };
        },
        doc(id: string) {
          return { id };
        },
      };
    }
    async runTransaction(fn: (tx: any) => Promise<any>) {
      return fn({
        get: async (ref: { id: string }) => ({
          exists: db.docs.has(ref.id),
          data: () => structuredClone(db.docs.get(ref.id)),
        }),
        update: (ref: { id: string }, changes: Record<string, any>) => {
          db.updates.push(structuredClone(changes));
          db.docs.set(ref.id, { ...db.docs.get(ref.id), ...structuredClone(changes) });
        },
      });
    }
  },
}));

import { FirestoreChoreStore } from "../apps/api/src/firestore-store";

const chore = {
  id: "furnace",
  title: "Check furnace filter",
  repeat: { every: 3, unit: "months" as const },
  firstDueDate: "2026-12-15",
  lastDoneDate: "2026-12-20",
  importance: 2,
  notes: "Keep these notes",
};

beforeEach(() => {
  db.docs.clear();
  db.updates.length = 0;
  db.docs.set(chore.id, structuredClone(chore));
});

describe("H-355 — saving edits in Firestore", () => {
  it("BUB-4, BUB-22, BUB-23: Firestore writes only the title and repeat", async () => {
    const store = new FirestoreChoreStore({ projectId: "test" });
    const change = { title: "Replace filter", repeat: { every: 2, unit: "weeks" as const } };
    expect(await store.editChore(chore.id, change)).toEqual({ ...chore, ...change });
    expect(db.updates).toEqual([change]);
    expect(db.docs.get(chore.id)).toEqual({ ...chore, ...change });
  });

  it("BUB-22, BUB-23: Firestore does not create a chore when editing a missing one", async () => {
    const store = new FirestoreChoreStore({ projectId: "test" });
    expect(await store.editChore("missing", { title: "Missing", repeat: { every: 1, unit: "days" } })).toBeNull();
    expect(db.docs.has("missing")).toBe(false);
  });
});
