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
import type { ChoreEdit } from "../apps/api/src/app";

const chore = {
  id: "hose",
  title: "Reopen outdoor hose bibs",
  repeat: { every: 12, unit: "months" as const },
  firstDueDate: "2027-04-01",
  lastDoneDate: null,
  notes: "Keep these notes",
};

beforeEach(() => {
  db.docs.clear();
  db.updates.length = 0;
  db.docs.set(chore.id, structuredClone(chore));
});

describe("H-357 — saving fixed times of year in Firestore", () => {
  it("BUB-4, BUB-93, BUB-94, BUB-79, BUB-80: Firestore saves the next due date after editing and marking done, and Undo restores it", async () => {
    const store = new FirestoreChoreStore({ projectId: "test" });
    const edit: ChoreEdit = { title: chore.title, repeat: { unit: "year", month: 4, day: 1 }, editedOn: "2026-12-30" };
    const edited = await store.editChore(chore.id, edit);
    expect(edited?.scheduledDueDate).toBe("2027-04-01");
    expect(db.docs.get(chore.id)?.repeat).toEqual({ unit: "year", month: 4, day: 1 });

    const renamed = await store.editChore(chore.id, { ...edit, title: "Reopen hose bibs", editedOn: "2028-01-01" });
    expect(renamed?.scheduledDueDate).toBe("2027-04-01");

    const done = await store.markDone(chore.id, "2027-03-20");
    expect(done?.scheduledDueDate).toBe("2028-04-01");
    expect(db.docs.get(chore.id)?.scheduledDueDate).toBe("2028-04-01");

    db.docs.get(chore.id)!.notes = "Newer notes";
    const undone = await store.restoreLastDone(chore.id, null);
    expect(undone?.lastDoneDate).toBeNull();
    expect(undone?.scheduledDueDate).toBe("2027-04-01");
    expect(db.docs.get(chore.id)).toMatchObject({ scheduledDueDate: "2027-04-01", lastDoneDate: null, notes: "Newer notes" });
  });
});
