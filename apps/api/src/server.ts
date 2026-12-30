import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp, MemoryChoreStore } from "./app.js";
import { FirestoreChoreStore } from "./firestore-store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const useFirestore = process.env.STORAGE_BACKEND === "firestore";

const store = useFirestore
  ? new FirestoreChoreStore({ projectId: process.env.GOOGLE_CLOUD_PROJECT })
  : new MemoryChoreStore();

const app = createApp({ store });

const webDist = resolve(__dirname, "../../web/dist");
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get("/{*path}", (_req, res) => {
    res.sendFile(resolve(webDist, "index.html"));
  });
}

app.listen(port, () => {
  console.log(`bubbles api listening on http://localhost:${port} (storage=${useFirestore ? "firestore" : "memory"})`);
});
