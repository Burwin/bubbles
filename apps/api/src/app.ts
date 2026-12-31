import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { OAuth2Client } from "google-auth-library";
import { SEED_CHORES, isChoreImportance, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import { isCalendarDate, isRepeatWithinLimit, isTitleWithinLimit, isValidRepeatCount, type RepeatInterval } from "@bubbles/core";

export const DEFAULT_OWNER_EMAIL = "burwin.harris@gmail.com";
const SESSION_COOKIE = "bubbles_session";

export interface ChoreEdit {
  title: string;
  repeat: RepeatInterval;
  importance?: number;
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
    const updated = { ...current, lastDoneDate };
    this.chores.set(id, updated);
    return structuredClone(updated);
  }

  // BUB-79, BUB-80: put back only when the chore was last done.
  async restoreLastDone(id: string, lastDoneDate: string | null): Promise<HomeMaintenanceChore | null> {
    const current = this.chores.get(id);
    if (!current) return null;
    const updated = { ...current, lastDoneDate };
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
    const updated = {
      ...current,
      title: changes.title,
      repeat: { every: changes.repeat.every, unit: changes.repeat.unit },
      ...(changes.importance !== undefined ? { importance: changes.importance } : {}),
    };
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
  if (
    !repeat ||
    !isValidRepeatCount(repeat.every) ||
    !["days", "weeks", "months"].includes(repeat.unit) ||
    !isRepeatWithinLimit(repeat)
  ) {
    return null;
  }
  if (!isCalendarDate(body.firstDueDate)) {
    return null;
  }
  // BUB-32, BUB-33: explicitly omit any promise or priority fields
  const chore: HomeMaintenanceChore = {
    id,
    title: body.title.trim(),
    repeat: { every: repeat.every, unit: repeat.unit },
    firstDueDate: body.firstDueDate,
    lastDoneDate: typeof body.lastDoneDate === "string" ? body.lastDoneDate : null,
    notes: typeof body.notes === "string" ? body.notes : "",
  };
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
      !repeat ||
      !isValidRepeatCount(repeat.every) ||
      !["days", "weeks", "months"].includes(repeat.unit) ||
      !isRepeatWithinLimit(repeat) ||
      (body.importance !== undefined && !isChoreImportance(body.importance))
    ) {
      res.status(400).json({ error: "Invalid chore payload." });
      return;
    }
    const saved = id
      ? await store.editChore(id, {
          title: title.trim(),
          repeat: { every: repeat.every, unit: repeat.unit },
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
