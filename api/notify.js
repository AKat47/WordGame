import webpush       from "web-push";
import { connectDB }  from "./_db.js";
import { Subscription } from "../server/models/Subscription.js";
import { Progress }   from "../server/models/Progress.js";

webpush.setVapidDetails(
  `mailto:${process.env.VAPID_EMAIL}`,
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

const MESSAGES = [
  { title: "🌱 Word Garden", body: "Time to practise! Keep your streak alive — just 5 minutes." },
  { title: "📖 Word Garden", body: "New words are waiting for you. Come back and play!" },
  { title: "🔥 Word Garden", body: "Don't break your streak! A quick game is all it takes." },
  { title: "🌻 Word Garden", body: "Your word garden needs tending. Play a round today!" },
  { title: "⭐ Word Garden", body: "Earn XP and grow your vocabulary. Open Word Garden now!" },
];

export default async function handler(req, res) {
  // Only allow GET (Vercel cron) or POST with secret for manual trigger
  if (req.method !== "GET" && req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });

  // Always require CRON_SECRET — refuse all requests if env var is missing
  if (!process.env.CRON_SECRET) {
    console.error("CRON_SECRET env var is not set — refusing notify request");
    return res.status(500).json({ error: "Server misconfiguration: CRON_SECRET not set" });
  }
  const secret = req.headers["x-cron-secret"] || req.query.secret;
  if (secret !== process.env.CRON_SECRET)
    return res.status(401).json({ error: "Unauthorised" });

  try {
    await connectDB();

    const today = new Date().toISOString().slice(0, 10);
    const subs  = await Subscription.find({});

    // Batch-fetch all progress docs in one query instead of N+1 per-user lookups
    const userIds  = [...new Set(subs.map(s => s.userId))];
    const progDocs = await Progress.find({ userId: { $in: userIds } });
    const progMap  = new Map(progDocs.map(p => [p.userId, p.data]));

    let sent = 0, skipped = 0, removed = 0;

    for (const sub of subs) {
      // Skip users who already played today (ISO date matches progress.js)
      const data = progMap.get(sub.userId);
      if (data?.lastPlayedDate === today) { skipped++; continue; }

      const msg = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
      const payload = JSON.stringify({ title: msg.title, body: msg.body });

      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload
        );
        sent++;
      } catch (err) {
        // 410 Gone = subscription expired → remove it
        if (err.statusCode === 410 || err.statusCode === 404) {
          await Subscription.deleteOne({ _id: sub._id });
          removed++;
        }
      }
    }

    res.json({ ok: true, sent, skipped, removed });
  } catch (err) {
    console.error("notify error:", err);
    res.status(500).json({ error: err.message });
  }
}
