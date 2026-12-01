import crypto from "node:crypto";

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return crypto.createHash("sha256").update("figma-token-key:" + secret).digest();
}
export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}
export function decrypt(blob: string) {
  const [iv, tag, enc] = blob.split(".").map(s => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}
export function workerSecret() {
  return crypto.createHash("sha256").update("worker:" + (process.env.AUTH_SECRET || "")).digest("hex");
}
export function randomUrlSafe(bytes = 32) { return crypto.randomBytes(bytes).toString("base64url"); }
export function sha256url(s: string) { return crypto.createHash("sha256").update(s).digest("base64url"); }
