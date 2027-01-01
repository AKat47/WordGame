import { connectDB }  from "../_db.js";
import { UserWords }  from "../../server/models/UserWords.js";
import { isValidUserId, sanitizeWordList } from "../../server/lib/validation.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,PUT,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET" && req.method !== "PUT")
    return res.status(405).json({ error: "Method not allowed" });

  const { userId } = req.query;
  if (!isValidUserId(userId)) return res.status(400).json({ error: "Invalid userId" });

  // Guard against malformed or runaway payloads (Atlas free-tier storage)
  let words;
  if (req.method === "PUT") {
    const result = sanitizeWordList(req.body);
    if (result.error) return res.status(400).json({ error: result.error });
    words = result.words;
  }

  try {
    await connectDB();

    if (req.method === "GET") {
      const doc = await UserWords.findOne({ userId });
      return res.json(doc ? doc.words : []);
    }

    const doc = await UserWords.findOneAndUpdate(
      { userId },
      { $set: { words } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    return res.json(doc.words);
  } catch (err) {
    console.error("words handler error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
}
