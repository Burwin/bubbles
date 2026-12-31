import { Firestore } from "@google-cloud/firestore";
import { SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import type { ChoreEdit, ChoreStore } from "./app.js";

export class FirestoreChoreStore implements ChoreStore {
  private readonly db: Firestore;
  private readonly collectionName: string;
  private seeded = false;

  constructor(options?: { projectId?: string; collectionName?: string }) {
    this.db = new Firestore(options?.projectId ? { projectId: options.projectId } : undefined);
    this.collectionName = options?.collectionName ?? "chores";
  }

  private async ensureSeeded(): Promise<void> {
    if (this.seeded) return;
    const col = this.db.collection(this.collectionName);
    const snap = await col.limit(1).get();
    if (snap.empty) {
      const batch = this.db.batch();
      for (const chore of SEED_CHORES) {
        batch.set(col.doc(chore.id), chore);
      }
      await batch.commit();
    }
    this.seeded = true;
  }

  async list(): Promise<HomeMaintenanceChore[]> {
    await this.ensureSeeded();
    const snap = await this.db.collection(this.collectionName).get();
    return snap.docs.map((doc) => doc.data() as HomeMaintenanceChore);
  }

  async save(chore: HomeMaintenanceChore): Promise<HomeMaintenanceChore> {
    await this.ensureSeeded();
    await this.db.collection(this.collectionName).doc(chore.id).set(chore);
    return chore;
  }

  async markDone(id: string, lastDoneDate: string): Promise<HomeMaintenanceChore | null> {
    await this.ensureSeeded();
    const ref = this.db.collection(this.collectionName).doc(id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const current = snap.data() as HomeMaintenanceChore;
      tx.update(ref, { lastDoneDate });
      return { ...current, lastDoneDate };
    });
  }

  // BUB-79, BUB-80: put back only when the chore was last done.
  async restoreLastDone(id: string, lastDoneDate: string | null): Promise<HomeMaintenanceChore | null> {
    await this.ensureSeeded();
    const ref = this.db.collection(this.collectionName).doc(id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const current = snap.data() as HomeMaintenanceChore;
      tx.update(ref, { lastDoneDate });
      return { ...current, lastDoneDate };
    });
  }

  // BUB-22, BUB-23: preserve notes, completion date, and every other field.
  async editChore(id: string, changes: ChoreEdit): Promise<HomeMaintenanceChore | null> {
    await this.ensureSeeded();
    const ref = this.db.collection(this.collectionName).doc(id);
    const update = {
      title: changes.title,
      repeat: { every: changes.repeat.every, unit: changes.repeat.unit },
      ...(changes.importance !== undefined ? { importance: changes.importance } : {}),
    };
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const current = snap.data() as HomeMaintenanceChore;
      tx.update(ref, update);
      return { ...current, ...update };
    });
  }

  async updateNotes(id: string, notes: string): Promise<HomeMaintenanceChore | null> {
    await this.ensureSeeded();
    const ref = this.db.collection(this.collectionName).doc(id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const current = snap.data() as HomeMaintenanceChore;
      tx.update(ref, { notes });
      return { ...current, notes };
    });
  }

  async delete(id: string): Promise<void> {
    await this.ensureSeeded();
    await this.db.collection(this.collectionName).doc(id).delete();
  }
}
