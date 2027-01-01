import { connectDB }   from "../_db.js";
import { Subscription } from "../../server/models/Subscription.js";
import { isValidUserId, validateSubscription } from "../../server/lib/validation.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST" && req.method !== "DELETE")
    return res.status(405).json({ error: "Method not allowed" });

  const { userId } = req.query;
  if (!isValidUserId(userId)) return res.status(400).json({ error: "Invalid userId" });

  try {
    // POST — save / update subscription
    if (req.method === "POST") {
      const invalid = validateSubscription(req.body);
      if (invalid) return res.status(400).json({ error: invalid });
      const { endpoint, keys } = req.body;

      await connectDB();
      await Subscription.findOneAndUpdate(
        { endpoint },
        { userId, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
        { upsert: true, returnDocument: "after" }
      );
      return res.status(201).json({ ok: true });
    }

    // DELETE — unsubscribe (only the caller's own subscription)
    const endpoint = req.body?.endpoint;
    if (typeof endpoint === "string" && endpoint) {
      await connectDB();
      await Subscription.deleteOne({ endpoint, userId });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("subscribe handler error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
}
