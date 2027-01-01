// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  isValidUserId, validateProgress, sanitizeWordList, normaliseShareCode,
  randomShareCode, SHARE_CHARS, isAllowedPushEndpoint, validateSubscription,
  isAuthorisedCron, redactMongoUri, MAX_PROGRESS_BYTES,
} from "../server/lib/validation.js";

/* ── Mongo / web-push mocks for handler tests ──────────────────────── */
const db = vi.hoisted(() => ({
  Progress:     { findOne: vi.fn(), findOneAndUpdate: vi.fn(), find: vi.fn() },
  UserWords:    { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
  Share:        { findOne: vi.fn(), exists: vi.fn(), create: vi.fn() },
  Subscription: { findOneAndUpdate: vi.fn(), deleteOne: vi.fn(), find: vi.fn() },
  webpush:      { setVapidDetails: vi.fn(), sendNotification: vi.fn() },
}));
vi.mock("../api/_db.js", () => ({ connectDB: vi.fn(async () => {}) }));
vi.mock("../server/models/Progress.js", () => ({ Progress: db.Progress }));
vi.mock("../server/models/UserWords.js", () => ({ UserWords: db.UserWords }));
vi.mock("../server/models/Share.js", () => ({ Share: db.Share }));
vi.mock("../server/models/Subscription.js", () => ({ Subscription: db.Subscription }));
vi.mock("web-push", () => ({ default: db.webpush }));

function mockRes() {
  const res = { statusCode: 200, body: undefined, headers: {} };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.end = () => res;
  return res;
}
async function call(handler, req) {
  const res = mockRes();
  await handler({ headers: {}, query: {}, ...req }, res);
  return res;
}

const UID = "3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b";
const FCM = "https://fcm.googleapis.com/fcm/send/abc123";

/* ── Pure validation helpers ───────────────────────────────────────── */
describe("validation helpers", () => {
  it("accepts only UUID-shaped user ids", () => {
    expect(isValidUserId(UID)).toBe(true);
    for (const bad of ["", "abc", [UID], { $ne: null }, `${UID}x`, "../etc/passwd", undefined])
      expect(isValidUserId(bad)).toBe(false);
  });

  it("validates progress payloads by shape and size", () => {
    expect(validateProgress({ xp: 1 })).toBeNull();
    expect(validateProgress([1])).toMatch(/object/);
    expect(validateProgress(null)).toMatch(/object/);
    expect(validateProgress({ blob: "x".repeat(MAX_PROGRESS_BYTES) })).toMatch(/too large/);
  });

  it("sanitises word lists and rejects malformed entries", () => {
    expect(sanitizeWordList([{ word: "zest", meaning: "m", extra: { $gt: 1 } }]))
      .toEqual({ words: [{ word: "zest", meaning: "m" }] });
    expect(sanitizeWordList("nope").error).toBeTruthy();
    expect(sanitizeWordList([{ word: { $ne: 1 } }]).error).toBeTruthy();
    expect(sanitizeWordList([{ word: "a", meaning: 5 }]).error).toBeTruthy();
    expect(sanitizeWordList([{ word: "a".repeat(101) }]).error).toMatch(/too long/);
    expect(sanitizeWordList(Array(501).fill({ word: "a" })).error).toMatch(/exceed/);
  });

  it("normalises share codes and generates codes from the safe alphabet", () => {
    expect(normaliseShareCode(" abc234 ")).toBe("ABC234");
    expect(normaliseShareCode(["ABC234"])).toBeNull();
    expect(normaliseShareCode("AB$CD")).toBeNull();
    const code = randomShareCode();
    expect(code).toHaveLength(6);
    expect([...code].every(c => SHARE_CHARS.includes(c))).toBe(true);
  });

  it("only allows https endpoints on known push services", () => {
    expect(isAllowedPushEndpoint(FCM)).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x", "https://evil.example.com/x", "https://fcm.googleapis.com.evil.com/x",
      "https://169.254.169.254/latest/meta-data", "not a url", 42,
    ]) expect(isAllowedPushEndpoint(bad)).toBe(false);
  });

  it("validates subscription objects", () => {
    expect(validateSubscription({ endpoint: FCM, keys: { p256dh: "p", auth: "a" } })).toBeNull();
    expect(validateSubscription({ endpoint: FCM, keys: { p256dh: "p" } })).toBeTruthy();
    expect(validateSubscription({ endpoint: "https://evil.example.com", keys: { p256dh: "p", auth: "a" } })).toBeTruthy();
  });

  it("authorises cron via Bearer or x-cron-secret header only", () => {
    expect(isAuthorisedCron({ authorization: "Bearer s3cret" }, "s3cret")).toBe(true);
    expect(isAuthorisedCron({ "x-cron-secret": "s3cret" }, "s3cret")).toBe(true);
    expect(isAuthorisedCron({ authorization: "Bearer wrong!" }, "s3cret")).toBe(false);
    expect(isAuthorisedCron({}, "s3cret")).toBe(false);
    expect(isAuthorisedCron({ "x-cron-secret": "" }, "")).toBe(false);
  });

  it("redacts credentials from Mongo URIs", () => {
    expect(redactMongoUri("mongodb+srv://user:pw@cluster0.example.net/db")).toBe("mongodb+srv://***@cluster0.example.net/db");
    expect(redactMongoUri("mongodb://localhost:27017/db")).toBe("mongodb://localhost:27017/db");
  });
});

/* ── Handlers ──────────────────────────────────────────────────────── */
describe("api handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("progress: rejects invalid user ids and non-object bodies, hides internal errors", async () => {
    const { default: h } = await import("../api/progress/[userId].js");
    expect((await call(h, { method: "GET", query: { userId: [UID, "x"] } })).statusCode).toBe(400);
    expect((await call(h, { method: "PUT", query: { userId: UID }, body: [] })).statusCode).toBe(400);
    expect(db.Progress.findOneAndUpdate).not.toHaveBeenCalled();

    db.Progress.findOne.mockRejectedValueOnce(new Error("secret internal detail"));
    const res = await call(h, { method: "GET", query: { userId: UID } });
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("secret internal detail");

    db.Progress.findOneAndUpdate.mockResolvedValueOnce({ data: { xp: 5 } });
    const ok = await call(h, { method: "PUT", query: { userId: UID }, body: { xp: 5 } });
    expect(ok.body).toEqual({ xp: 5 });
  });

  it("words: stores only sanitised fields", async () => {
    const { default: h } = await import("../api/words/[userId].js");
    db.UserWords.findOneAndUpdate.mockImplementation(async (_q, u) => ({ words: u.$set.words }));
    const res = await call(h, { method: "PUT", query: { userId: UID }, body: [{ word: "zest", meaning: "m", junk: 1 }] });
    expect(res.body).toEqual([{ word: "zest", meaning: "m" }]);
    expect((await call(h, { method: "PUT", query: { userId: UID }, body: [{ word: 1 }] })).statusCode).toBe(400);
  });

  it("share: validates words and owner name; lookup rejects non-string codes", async () => {
    const { default: create } = await import("../api/share/index.js");
    const { default: lookup } = await import("../api/share/[code].js");
    expect((await call(create, { method: "POST", body: { words: [{ word: { a: 1 } }] } })).statusCode).toBe(400);
    expect((await call(create, { method: "POST", body: { words: [{ word: "a" }], ownerName: "x".repeat(41) } })).statusCode).toBe(400);
    db.Share.exists.mockResolvedValue(null);
    const ok = await call(create, { method: "POST", body: { words: [{ word: "a" }], ownerName: "Pia" } });
    expect(ok.statusCode).toBe(201);
    expect(db.Share.create.mock.calls[0][0].words).toEqual([{ word: "a" }]);

    expect((await call(lookup, { method: "GET", query: { code: ["A", "B"] } })).statusCode).toBe(400);
    expect(db.Share.findOne).not.toHaveBeenCalled();
  });

  it("subscribe: rejects non-push-service endpoints and scopes DELETE to the user", async () => {
    const { default: h } = await import("../api/subscribe/[userId].js");
    const evil = await call(h, { method: "POST", query: { userId: UID }, body: { endpoint: "https://evil.example.com/hook", keys: { p256dh: "p", auth: "a" } } });
    expect(evil.statusCode).toBe(400);
    expect(db.Subscription.findOneAndUpdate).not.toHaveBeenCalled();

    const ok = await call(h, { method: "POST", query: { userId: UID }, body: { endpoint: FCM, keys: { p256dh: "p", auth: "a", x: 1 } } });
    expect(ok.statusCode).toBe(201);
    expect(db.Subscription.findOneAndUpdate.mock.calls[0][1]).toEqual({ userId: UID, endpoint: FCM, keys: { p256dh: "p", auth: "a" } });

    await call(h, { method: "DELETE", query: { userId: UID }, body: { endpoint: FCM } });
    expect(db.Subscription.deleteOne).toHaveBeenCalledWith({ endpoint: FCM, userId: UID });
  });
});

describe("notify handler", () => {
  const ENV = { ...process.env };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(process.env, {
      CRON_SECRET: "cron-test-secret", VAPID_EMAIL: "test@example.com",
      VAPID_PUBLIC_KEY: "test-public", VAPID_PRIVATE_KEY: "test-private",
    });
  });
  afterEach(() => { process.env = { ...ENV }; });

  it("refuses requests without the secret and ignores query-string secrets", async () => {
    const { default: h } = await import("../api/notify.js");
    expect((await call(h, { method: "GET" })).statusCode).toBe(401);
    expect((await call(h, { method: "GET", query: { secret: "cron-test-secret" } })).statusCode).toBe(401);
    expect(db.Subscription.find).not.toHaveBeenCalled();
  });

  it("accepts Vercel Cron's Bearer header and only pushes to allowed endpoints", async () => {
    const { default: h } = await import("../api/notify.js");
    db.Subscription.find.mockResolvedValue([
      { _id: 1, userId: UID, endpoint: FCM, keys: { p256dh: "p", auth: "a" } },
      { _id: 2, userId: UID, endpoint: "https://evil.example.com/x", keys: { p256dh: "p", auth: "a" } },
    ]);
    db.Progress.find.mockResolvedValue([]);
    db.webpush.sendNotification.mockResolvedValue({});
    const res = await call(h, { method: "GET", headers: { authorization: "Bearer cron-test-secret" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, sent: 1, skipped: 1 });
    expect(db.webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(db.webpush.sendNotification.mock.calls[0][0].endpoint).toBe(FCM);
  });

  it("returns 500 (not a crash) when VAPID keys are missing", async () => {
    vi.resetModules();
    delete process.env.VAPID_PRIVATE_KEY;
    const { default: h } = await import("../api/notify.js");
    const res = await call(h, { method: "GET", headers: { authorization: "Bearer cron-test-secret" } });
    expect(res.statusCode).toBe(500);
    expect(res.body.error).toMatch(/VAPID/);
  });
});
