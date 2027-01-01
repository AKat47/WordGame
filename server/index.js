import "dotenv/config";
import express    from "express";
import cors       from "cors";
import mongoose   from "mongoose";
import { Progress }  from "./models/Progress.js";
import { UserWords } from "./models/UserWords.js";
import {
  isValidUserId, validateProgress, sanitizeWordList, redactMongoUri,
} from "./lib/validation.js";

/* ── Config ──────────────────────────────────────────────────────── */
const PORT      = process.env.PORT      || 3001;
const MONGO_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/word-garden";

/* ── Express setup ───────────────────────────────────────────────── */
const app = express();
app.use(cors());
app.use(express.json({ limit: "300kb" }));

// Reject malformed user IDs before they reach a Mongo query
app.param("userId", (req, res, next, id) =>
  isValidUserId(id) ? next() : res.status(400).json({ error: "Invalid userId" })
);

const serverError = (label, res) => err => {
  console.error(label, err);
  res.status(500).json({ error: "Internal server error" });
};

/* ── MongoDB connection ──────────────────────────────────────────── */
mongoose
  .connect(MONGO_URI)
  .then(() => console.log("✅  MongoDB connected →", redactMongoUri(MONGO_URI)))
  .catch(err => console.error("❌  MongoDB error:", err.message));

/* ── Health check ────────────────────────────────────────────────── */
app.get("/api/health", (_req, res) => res.json({ ok: true }));

/* ── GET /api/progress/:userId ───────────────────────────────────── */
app.get("/api/progress/:userId", async (req, res) => {
  try {
    const doc = await Progress.findOne({ userId: req.params.userId });
    // Return null (not 404) so the client can detect "no record yet"
    res.json(doc ? doc.data : null);
  } catch (err) {
    serverError("GET progress error:", res)(err);
  }
});

/* ── PUT /api/progress/:userId  (upsert) ─────────────────────────── */
app.put("/api/progress/:userId", async (req, res) => {
  const invalid = validateProgress(req.body);
  if (invalid) return res.status(400).json({ error: invalid });
  try {
    const doc = await Progress.findOneAndUpdate(
      { userId: req.params.userId },
      { $set: { data: req.body } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    res.json(doc.data);
  } catch (err) {
    serverError("PUT progress error:", res)(err);
  }
});

/* ── GET /api/words/:userId ──────────────────────────────────────── */
app.get("/api/words/:userId", async (req, res) => {
  try {
    const doc = await UserWords.findOne({ userId: req.params.userId });
    res.json(doc ? doc.words : []);
  } catch (err) {
    serverError("GET words error:", res)(err);
  }
});

/* ── PUT /api/words/:userId  (upsert full list) ──────────────────── */
app.put("/api/words/:userId", async (req, res) => {
  const { words, error } = sanitizeWordList(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const doc = await UserWords.findOneAndUpdate(
      { userId: req.params.userId },
      { $set: { words } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    res.json(doc.words);
  } catch (err) {
    serverError("PUT words error:", res)(err);
  }
});

/* ── Start ───────────────────────────────────────────────────────── */
app.listen(PORT, "0.0.0.0", () =>
  console.log(`🌱  Word Garden API  →  http://0.0.0.0:${PORT}`)
);
