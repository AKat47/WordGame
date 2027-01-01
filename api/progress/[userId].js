import { connectDB } from "../_db.js";
import { Progress }  from "../../server/models/Progress.js";
import { isValidUserId, validateProgress } from "../../server/lib/validation.js";

export default async function handler(req, res) {
  // CORS headers (in case called from a different origin)
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,PUT,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET" && req.method !== "PUT")
    return res.status(405).json({ error: "Method not allowed" });

  const { userId } = req.query;
  if (!isValidUserId(userId)) return res.status(400).json({ error: "Invalid userId" });

  if (req.method === "PUT") {
    const invalid = validateProgress(req.body);
    if (invalid) return res.status(400).json({ error: invalid });
  }

  try {
    await connectDB();

    if (req.method === "GET") {
      const doc = await Progress.findOne({ userId });
      return res.json(doc ? doc.data : null);
    }

    const doc = await Progress.findOneAndUpdate(
      { userId },
      { $set: { data: req.body } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    return res.json(doc.data);
  } catch (err) {
    console.error("progress handler error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
}
