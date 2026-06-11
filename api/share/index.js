// POST /api/share  — create a share, return a 6-char code
import { connectDB } from "../_db.js";
import { Share }     from "../../server/models/Share.js";

// Unambiguous characters (no 0/O or 1/I confusion)
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(len = 6) {
  let code = "";
  for (let i = 0; i < len; i++)
    code += CHARS[Math.floor(Math.random() * CHARS.length)];
  return code;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST")   return res.status(405).json({ error: "Method not allowed" });

  const { words, ownerName } = req.body ?? {};
  if (!Array.isArray(words) || words.length === 0)
    return res.status(400).json({ error: "words array is required" });

  try {
    await connectDB();

    // Generate a unique code (retry up to 5 times on collision)
    let code, attempts = 0;
    do {
      code = randomCode();
      attempts++;
    } while (attempts < 5 && (await Share.exists({ code })));

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    await Share.create({ code, words, ownerName: ownerName ?? "", expiresAt });

    return res.status(201).json({ code, expiresAt });
  } catch (err) {
    console.error("share create error:", err);
    return res.status(500).json({ error: err.message });
  }
}
