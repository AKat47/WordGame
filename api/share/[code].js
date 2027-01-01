// GET /api/share/:code  — fetch a shared word bank by code
import { connectDB } from "../_db.js";
import { Share }     from "../../server/models/Share.js";
import { normaliseShareCode } from "../../server/lib/validation.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET")    return res.status(405).json({ error: "Method not allowed" });

  if (!req.query.code) return res.status(400).json({ error: "code is required" });
  const code = normaliseShareCode(req.query.code);
  if (!code) return res.status(400).json({ error: "Invalid code" });

  try {
    await connectDB();
    const share = await Share.findOne({ code });
    if (!share)          return res.status(404).json({ error: "Code not found or expired" });
    if (share.expiresAt < new Date()) return res.status(410).json({ error: "Code has expired" });

    return res.json({
      words:     share.words,
      ownerName: share.ownerName,
      expiresAt: share.expiresAt,
      count:     share.words.length,
    });
  } catch (err) {
    console.error("share fetch error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}
