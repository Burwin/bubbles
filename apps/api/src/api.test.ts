import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp, MemoryChoreStore, type TokenVerifier } from "./app";

const OWNER = "burwin.harris@gmail.com";

const mockVerifier: TokenVerifier = {
  async verifyIdToken(idToken: string) {
    if (idToken === "valid-owner-token") {
      return { email: OWNER, email_verified: true, name: "Michael Harris" };
    }
    if (idToken === "valid-other-token") {
      return { email: "someone-else@gmail.com", email_verified: true, name: "Other User" };
    }
    return null;
  },
};

describe("apps/api — Google sign-in, owner-only access, and server storage rules", () => {
  it("BUB-1: the owner signs in to bubbles with Google", async () => {
    const app = createApp({
      ownerEmail: OWNER,
      sessionSecret: "test-secret",
      store: new MemoryChoreStore(),
      verifier: mockVerifier,
    });

    const res = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "valid-owner-token" });

    expect(res.status).toBe(200);
    expect(res.body.email).toBe(OWNER);
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("BUB-2: only the owner's account can see the owner's chores", async () => {
    const app = createApp({
      ownerEmail: OWNER,
      sessionSecret: "test-secret",
      store: new MemoryChoreStore(),
      verifier: mockVerifier,
    });

    // Unauthenticated request refused
    const unauth = await request(app).get("/api/chores");
    expect(unauth.status).toBe(401);

    // Non-owner Google account refused at sign-in
    const otherLogin = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "valid-other-token" });
    expect(otherLogin.status).toBe(403);

    // Non-owner Bearer token refused on GET /api/chores
    const otherGet = await request(app)
      .get("/api/chores")
      .set("Authorization", "Bearer valid-other-token");
    expect(otherGet.status).toBe(403);

    // Owner can see all 15 seeded chores
    const ownerLogin = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "valid-owner-token" });
    const cookie = ownerLogin.headers["set-cookie"];
    const ownerGet = await request(app)
      .get("/api/chores")
      .set("Cookie", cookie);
    expect(ownerGet.status).toBe(200);
    expect(ownerGet.body.chores).toHaveLength(15);
  });

  it("BUB-3: only the owner's account can change the owner's chores", async () => {
    const app = createApp({
      ownerEmail: OWNER,
      sessionSecret: "test-secret",
      store: new MemoryChoreStore(),
      verifier: mockVerifier,
    });

    const samplePayload = {
      id: "test-chore",
      title: "Test chore",
      repeat: { every: 30, unit: "days" },
      firstDueDate: "2027-01-15",
      lastDoneDate: null,
      notes: "",
    };

    // Unauthenticated change refused
    const unauthPut = await request(app).put("/api/chores/test-chore").send(samplePayload);
    expect(unauthPut.status).toBe(401);

    // Non-owner change refused
    const otherPut = await request(app)
      .put("/api/chores/test-chore")
      .set("Authorization", "Bearer valid-other-token")
      .send(samplePayload);
    expect(otherPut.status).toBe(403);
  });

  it("BUB-4: the owner's chores are saved on the server that runs bubbles", async () => {
    const store = new MemoryChoreStore();
    const app = createApp({
      ownerEmail: OWNER,
      sessionSecret: "test-secret",
      store,
      verifier: mockVerifier,
    });

    const login = await request(app)
      .post("/api/auth/google")
      .send({ idToken: "valid-owner-token" });
    const cookie = login.headers["set-cookie"];

    // Save a chore on the server
    const put = await request(app)
      .put("/api/chores/persisted-1")
      .set("Cookie", cookie)
      .send({
        id: "persisted-1",
        title: "Persisted chore",
        repeat: { every: 14, unit: "days" },
        firstDueDate: "2027-01-10",
        lastDoneDate: null,
        notes: "Saved on server",
      });
    expect(put.status).toBe(200);

    // Re-fetching from a fresh app instance sharing the same server store returns it
    const app2 = createApp({
      ownerEmail: OWNER,
      sessionSecret: "test-secret",
      store,
      verifier: mockVerifier,
    });
    const get = await request(app2).get("/api/chores").set("Cookie", cookie);
    expect(get.status).toBe(200);
    expect(get.body.chores.some((c: any) => c.id === "persisted-1")).toBe(true);
  });
});
