import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { OAuth2Client } from "google-auth-library";
import { SEED_CHORES, isChoreImportance, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import {
  firstFixedDueOnOrAfter,
  fixedScheduledDue,
  isCalendarDate,
  isFixedYearRepeat,
  isRepeatWithinLimit,
  isTitleWithinLimit,
  isValidFixedYearRepeat,
  isValidRepeatCount,
  nextFixedDueAfterDone,
  type ChoreRepeat,
} from "@bubbles/core";

export const DEFAULT_OWNER_EMAIL = "burwin.harris@gmail.com";
const SESSION_COOKIE = "bubbles_session";

export interface ChoreEdit {
  title: string;
  repeat: ChoreRepeat;
  importance?: number;
  // The owner's local day of the edit, used when the edit sets a fixed time of year (BUB-93).
  editedOn?: string;
}

export function isValidChoreRepeat(repeat: unknown): repeat is ChoreRepeat {
  if (isFixedYearRepeat(repeat)) return isValidFixedYearRepeat(repeat);
  const r = repeat as { every?: unknown; unit?: unknown } | null;
  return (
    !!r &&
    isValidRepeatCount(r.every) &&
    ["days", "weeks", "months"].includes(r.unit as string) &&
    isRepeatWithinLimit(r as { every: number; unit: "days" | "weeks" | "months" })
  );
}

function copyRepeat(repeat: ChoreRepeat): ChoreRepeat {
  return isFixedYearRepeat(repeat)
    ? { unit: "year", month: repeat.month, day: repeat.day }
    : { every: repeat.every, unit: repeat.unit };
}

function sameRepeat(a: ChoreRepeat, b: ChoreRepeat): boolean {
  if (isFixedYearRepeat(a) || isFixedYearRepeat(b)) {
    return isFixedYearRepeat(a) && isFixedYearRepeat(b) && a.month === b.month && a.day === b.day;
  }
  return a.every === b.every && a.unit === b.unit;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

// BUB-51, BUB-94: record the day done; a fixed-time-of-year chore also moves to its next due date,
// remembering the due date it replaced so Undo can put it back.
export function completionChanges(current: HomeMaintenanceChore, lastDoneDate: string): Partial<HomeMaintenanceChore> {
  if (!isFixedYearRepeat(current.repeat)) {
    return current.dueBeforeDone ? { lastDoneDate, dueBeforeDone: null } : { lastDoneDate };
  }
  return {
    lastDoneDate,
    scheduledDueDate: nextFixedDueAfterDone(current.repeat, lastDoneDate, fixedScheduledDue(current)),
    dueBeforeDone: { scheduledDueDate: current.scheduledDueDate ?? null, repeat: copyRepeat(current.repeat) },
  };
}

// BUB-79, BUB-80: put back when it was last done, and the due date marking done replaced,
// unless an edit has since given the chore a different repeat.
export function undoChanges(current: HomeMaintenanceChore, lastDoneDate: string | null): Partial<HomeMaintenanceChore> {
  const changes: Partial<HomeMaintenanceChore> = { lastDoneDate };
  const before = current.dueBeforeDone;
  if (before && isFixedYearRepeat(current.repeat) && sameRepeat(before.repeat, current.repeat)) {
    changes.scheduledDueDate = before.scheduledDueDate ?? current.firstDueDate;
  }
  if (before) changes.dueBeforeDone = null;
  return changes;
}

// BUB-93: an edit that gives a chore a different fixed time of year sets its next due date
// to the first time that month and day comes on or after the day of the edit.
export function editChanges(current: HomeMaintenanceChore, changes: ChoreEdit): Partial<HomeMaintenanceChore> {
  const update: Partial<HomeMaintenanceChore> = {
    title: changes.title,
    repeat: copyRepeat(changes.repeat),
    ...(changes.importance !== undefined ? { importance: changes.importance } : {}),
  };
  const next = changes.repeat;
  // BUB-80: a changed schedule replaces the due date, so a later Undo must keep the edit.
  if (current.dueBeforeDone && !sameRepeat(current.repeat, next)) {
    update.dueBeforeDone = null;
  }
  if (isFixedYearRepeat(next)) {
    const wasSame = isFixedYearRepeat(current.repeat) && sameRepeat(current.repeat, next);
    if (!wasSame) {
      const due = firstFixedDueOnOrAfter(next, changes.editedOn ?? todayUtc());
      update.scheduledDueDate = due;
      if (!current.lastDoneDate) update.firstDueDate = due;
    }
  } else if (isFixedYearRepeat(current.repeat) && !current.lastDoneDate) {
    // Switching a never-done chore back keeps the next due date it had.
    update.firstDueDate = fixedScheduledDue(current);
  }
  return update;
}

export interface ChoreStore {
  editChore(id: string, changes: ChoreEdit): Promise<HomeMaintenanceChore | null>;
  list(): Promise<HomeMaintenanceChore[]>;
  save(chore: HomeMaintenanceChore): Promise<HomeMaintenanceChore>;
  updateNotes(id: string, notes: string): Promise<HomeMaintenanceChore | null>;
  markDone(id: string, lastDoneDate: string): Promise<HomeMaintenanceChore | null>;
  restoreLastDone(id: string, lastDoneDate: string | null): Promise<HomeMaintenanceChore | null>;
  delete(id: string): Promise<void>;
}

export interface VerifiedUser {
  email?: string;
  email_verified?: boolean;
  name?: string;
}

export interface TokenVerifier {
  verifyIdToken(idToken: string): Promise<VerifiedUser | null>;
}

export class GoogleTokenVerifier implements TokenVerifier {
  private readonly client: OAuth2Client;
  private readonly clientId: string;

  constructor(clientId: string) {
    this.clientId = clientId;
    this.client = new OAuth2Client(clientId);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedUser | null> {
    if (!this.clientId) return null;
    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.clientId,
      });
      const payload = ticket.getPayload();
      if (!payload) return null;
      return {
        email: payload.email,
        email_verified: payload.email_verified,
        name: payload.name,
      };
    } catch {
      return null;
    }
  }
}

export class MemoryChoreStore implements ChoreStore {
  private readonly chores = new Map<string, HomeMaintenanceChore>();

  constructor(initial: HomeMaintenanceChore[] = SEED_CHORES) {
    for (const c of initial) {
      this.chores.set(c.id, structuredClone(c));
    }
  }

  async list(): Promise<HomeMaintenanceChore[]> {
    return Array.from(this.chores.values()).map((c) => structuredClone(c));
  }

  async save(chore: HomeMaintenanceChore): Promise<HomeMaintenanceChore> {
    const copy = structuredClone(chore);
    this.chores.set(copy.id, copy);
    return structuredClone(copy);
  }

  async markDone(id: string, lastDoneDate: string): Promise<HomeMaintenanceChore | null> {
    const current = this.chores.get(id);
    if (!current) return null;
    const updated = { ...current, ...completionChanges(current, lastDoneDate) };
    this.chores.set(id, updated);
    return structuredClone(updated);
  }

  // BUB-79, BUB-80: put back only when the chore was last done.
  async restoreLastDone(id: string, lastDoneDate: string | null): Promise<HomeMaintenanceChore | null> {
    const current = this.chores.get(id);
    if (!current) return null;
    const updated = { ...current, ...undoChanges(current, lastDoneDate) };
    this.chores.set(id, updated);
    return structuredClone(updated);
  }

  async updateNotes(id: string, notes: string): Promise<HomeMaintenanceChore | null> {
    const current = this.chores.get(id);
    if (!current) return null;
    const updated = { ...current, notes };
    this.chores.set(id, updated);
    return structuredClone(updated);
  }

  async editChore(id: string, changes: ChoreEdit): Promise<HomeMaintenanceChore | null> {
    const current = this.chores.get(id);
    if (!current) return null;
    const updated = { ...current, ...editChanges(current, changes) };
    this.chores.set(id, updated);
    return structuredClone(updated);
  }

  async delete(id: string): Promise<void> {
    this.chores.delete(id);
  }
}

function signSession(email: string, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ email, iat: Date.now() }), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifySession(token: string, secret: string): { email: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed?.email === "string") {
      return { email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}

function parseCookies(header?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function sanitizeChore(id: string, body: any): HomeMaintenanceChore | null {
  if (!body || typeof body.title !== "string" || !body.title.trim() || !isTitleWithinLimit(body.title)) return null;
  const repeat = body.repeat;
  if (!isValidChoreRepeat(repeat)) {
    return null;
  }
  // BUB-92: a new fixed-time-of-year chore's first due date is set from the day it is added.
  if (isFixedYearRepeat(repeat)) {
    if (!isCalendarDate(body.addedOn)) return null;
  } else if (!isCalendarDate(body.firstDueDate)) {
    return null;
  }
  // BUB-32, BUB-33: explicitly omit any promise or priority fields
  const chore: HomeMaintenanceChore = {
    id,
    title: body.title.trim(),
    repeat: copyRepeat(repeat),
    firstDueDate: isFixedYearRepeat(repeat) ? firstFixedDueOnOrAfter(repeat, body.addedOn) : body.firstDueDate,
    lastDoneDate: typeof body.lastDoneDate === "string" ? body.lastDoneDate : null,
    notes: typeof body.notes === "string" ? body.notes : "",
  };
  if (isFixedYearRepeat(repeat)) {
    chore.scheduledDueDate = chore.firstDueDate;
  }
  // BUB-29, BUB-30, BUB-85 to BUB-87: optional, but a supplied value must be one of the choices.
  if (body.importance !== undefined) {
    if (!isChoreImportance(body.importance)) return null;
    chore.importance = body.importance;
  }
  return chore;
}

export interface CreateAppOptions {
  ownerEmail?: string;
  sessionSecret?: string;
  googleClientId?: string;
  store?: ChoreStore;
  verifier?: TokenVerifier;
  allowDevAuth?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const ownerEmail = (options.ownerEmail ?? process.env.OWNER_EMAIL ?? DEFAULT_OWNER_EMAIL).toLowerCase();
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString("hex");
  const googleClientId = options.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? "";
  const store: ChoreStore = options.store ?? new MemoryChoreStore();
  const verifier: TokenVerifier = options.verifier ?? new GoogleTokenVerifier(googleClientId);
  const allowDevAuth =
    (options.allowDevAuth ?? process.env.ALLOW_DEV_AUTH === "true") &&
    process.env.NODE_ENV !== "production";

  const app = express();
  // Set before parsing so that error responses are not stored either.
  app.use(["/api/chores", "/api/auth"], (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json());

  const setSessionCookie = (res: Response, email: string) => {
    const token = signSession(email, sessionSecret);
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
    );
  };

  async function resolveUserEmail(req: Request): Promise<{ email: string } | { status: 401 | 403; error: string }> {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[SESSION_COOKIE];
    if (sessionToken) {
      const session = verifySession(sessionToken, sessionSecret);
      if (session) {
        if (session.email.toLowerCase() !== ownerEmail) {
          return { status: 403, error: "Only the owner can access bubbles." };
        }
        return { email: session.email };
      }
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const idToken = authHeader.slice(7).trim();
      const verified = await verifier.verifyIdToken(idToken);
      if (!verified || !verified.email || !verified.email_verified) {
        return { status: 401, error: "Invalid Google token." };
      }
      if (verified.email.toLowerCase() !== ownerEmail) {
        return { status: 403, error: "Only the owner can access bubbles." };
      }
      return { email: verified.email };
    }

    return { status: 401, error: "Sign in with Google to access bubbles." };
  }

  async function requireOwner(req: Request, res: Response, next: NextFunction) {
    const result = await resolveUserEmail(req);
    if ("status" in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    next();
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/auth/me", async (req, res) => {
    const result = await resolveUserEmail(req);
    if ("status" in result) {
      res.json({
        authenticated: false,
        googleClientId,
        allowDevAuth,
      });
      return;
    }
    res.json({
      authenticated: true,
      email: result.email,
      googleClientId,
      allowDevAuth,
    });
  });

  // BUB-1, BUB-2: Sign in with Google, restricted strictly to the owner's verified email
  app.post("/api/auth/google", async (req, res) => {
    const idToken = typeof req.body?.idToken === "string" ? req.body.idToken : "";
    if (!idToken) {
      res.status(400).json({ error: "Missing idToken." });
      return;
    }
    const verified = await verifier.verifyIdToken(idToken);
    if (!verified || !verified.email || !verified.email_verified) {
      res.status(401).json({ error: "Could not verify Google sign-in." });
      return;
    }
    if (verified.email.toLowerCase() !== ownerEmail) {
      res.status(403).json({ error: "This account is not authorized for bubbles." });
      return;
    }
    setSessionCookie(res, verified.email);
    res.json({ email: verified.email, name: verified.name ?? "Owner" });
  });

  // Local/test-only sign-in helper; disabled in production
  app.post("/api/auth/dev", (_req, res) => {
    if (!allowDevAuth) {
      res.status(404).json({ error: "Not available." });
      return;
    }
    setSessionCookie(res, ownerEmail);
    res.json({ email: ownerEmail, name: "Owner (local dev)" });
  });

  app.post("/api/auth/logout", (_req, res) => {
    res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });

  // BUB-2, BUB-4: Read owner's chores from server storage
  app.get("/api/chores", requireOwner, async (_req, res) => {
    const chores = await store.list();
    res.json({ chores });
  });

  // BUB-3, BUB-4: Save owner's chore to server storage
  app.put("/api/chores/:id", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!id) {
      res.status(400).json({ error: "Missing chore id." });
      return;
    }
    const chore = sanitizeChore(id, req.body);
    if (!chore) {
      res.status(400).json({ error: "Invalid chore payload." });
      return;
    }
    const saved = await store.save(chore);
    res.json({ chore: saved });
  });

  // BUB-3, BUB-4, BUB-51, BUB-70: change only the last-done date, preserving notes and other fields.
  app.patch("/api/chores/:id/done", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    const lastDoneDate = req.body?.lastDoneDate;
    if (!isCalendarDate(lastDoneDate)) {
      res.status(400).json({ error: "The day the chore was done must be a calendar date." });
      return;
    }
    const saved = id ? await store.markDone(id, lastDoneDate) : null;
    if (!saved) {
      res.status(404).json({ error: "Chore not found." });
      return;
    }
    res.json({ chore: saved });
  });

  // BUB-3, BUB-79, BUB-80: undo changes only when the chore was last done, to a date or to never done.
  app.patch("/api/chores/:id/undo", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    const lastDoneDate = req.body?.lastDoneDate;
    if (lastDoneDate !== null && !isCalendarDate(lastDoneDate)) {
      res.status(400).json({ error: "The day the chore was last done must be a calendar date or empty." });
      return;
    }
    const saved = id ? await store.restoreLastDone(id, lastDoneDate) : null;
    if (!saved) {
      res.status(404).json({ error: "Chore not found." });
      return;
    }
    res.json({ chore: saved });
  });

  // BUB-3, BUB-4, BUB-22, BUB-23, BUB-31, BUB-65, BUB-66: change only the title, repeat, and supplied importance.
  app.patch("/api/chores/:id", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    const body = req.body;
    const title = body?.title;
    const repeat = body?.repeat;
    if (
      !body ||
      typeof title !== "string" ||
      !title.trim() ||
      !isTitleWithinLimit(title) ||
      !isValidChoreRepeat(repeat) ||
      (isFixedYearRepeat(repeat) && body.editedOn !== undefined && !isCalendarDate(body.editedOn)) ||
      (body.importance !== undefined && !isChoreImportance(body.importance))
    ) {
      res.status(400).json({ error: "Invalid chore payload." });
      return;
    }
    const saved = id
      ? await store.editChore(id, {
          title: title.trim(),
          repeat: copyRepeat(repeat),
          ...(typeof body.editedOn === "string" ? { editedOn: body.editedOn } : {}),
          ...(body.importance !== undefined ? { importance: body.importance } : {}),
        })
      : null;
    if (!saved) {
      res.status(404).json({ error: "Chore not found." });
      return;
    }
    res.json({ chore: saved });
  });

  // BUB-24: change only the notes, preserving any other changes to the chore.
  app.patch("/api/chores/:id/notes", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!req.body || typeof req.body.notes !== "string") {
      res.status(400).json({ error: "Notes must be text." });
      return;
    }
    const saved = id ? await store.updateNotes(id, req.body.notes) : null;
    if (!saved) {
      res.status(404).json({ error: "Chore not found." });
      return;
    }
    res.json({ chore: saved });
  });

  app.delete("/api/chores/:id", requireOwner, async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!id) {
      res.status(400).json({ error: "Missing chore id." });
      return;
    }
    await store.delete(id);
    res.status(204).end();
  });

  return app;
}
