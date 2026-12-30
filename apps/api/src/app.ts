import express from "express";
import type { HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";

export interface ChoreStore {
  list(): Promise<HomeMaintenanceChore[]>;
  save(chore: HomeMaintenanceChore): Promise<HomeMaintenanceChore>;
  delete(id: string): Promise<void>;
}

export interface TokenVerifier {
  verifyIdToken(idToken: string): Promise<{ email?: string; email_verified?: boolean; name?: string } | null>;
}

export class MemoryChoreStore implements ChoreStore {
  async list(): Promise<HomeMaintenanceChore[]> {
    throw new Error("Not implemented");
  }
  async save(_chore: HomeMaintenanceChore): Promise<HomeMaintenanceChore> {
    throw new Error("Not implemented");
  }
  async delete(_id: string): Promise<void> {
    throw new Error("Not implemented");
  }
}

export function createApp(_opts?: {
  ownerEmail?: string;
  sessionSecret?: string;
  store?: ChoreStore;
  verifier?: TokenVerifier;
  allowDevAuth?: boolean;
}) {
  const app = express();
  app.use(express.json());
  return app;
}
