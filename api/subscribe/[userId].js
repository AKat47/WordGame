import { connectDB }   from "../_db.js";
import { Subscription } from "../../server/models/Subscription.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    await connectDB();
    const { userId } = req.query;

    // POST — save / update subscription
    if (req.method === "POST") {
      const { endpoint, keys } = req.body;
      if (!endpoint || !keys?.p256dh || !keys?.auth)
        return res.status(400).json({ error: "Invalid subscription object" });

      await Subscription.findOneAndUpdate(
        { endpoint },
        { userId, endpoint, keys },
        { upsert: true, new: true }
      );
      return res.status(201).json({ ok: true });
    }

    // DELETE — unsubscribe
    if (req.method === "DELETE") {
      const { endpoint } = req.body;
      if (endpoint) await Subscription.deleteOne({ endpoint });
      return res.json({ ok: true });
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error("subscribe handler error:", err);
    res.status(500).json({ error: err.message });
  }
}
