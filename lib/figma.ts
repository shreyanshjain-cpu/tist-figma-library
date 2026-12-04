import { q } from "./db";
import { decrypt, encrypt } from "./crypto";

const API = "https://api.figma.com";
export const FIGMA_SCOPES = ["current_user:read", "file_content:read", "file_metadata:read"];

export function appUrl() {
  // APP_URL wins; on Vercel fall back to the project's production domain, so OAuth redirects stay stable.
  const explicit = process.env.APP_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod) return "https://" + prod.replace(/\/$/, "");
  return "http://localhost:3000";
}
export function redirectUri() { return appUrl() + "/api/auth/figma/callback"; }
export function figmaClient() {
  const id = (process.env.FIGMA_CLIENT_ID || "").trim(), secret = (process.env.FIGMA_CLIENT_SECRET || "").trim();
  if (!id || !secret) throw new Error("FIGMA_CLIENT_ID / FIGMA_CLIENT_SECRET are not set");
  return { id, secret };
}
function basic() {
  const { id, secret } = figmaClient();
  return "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");
}

export async function exchangeCode(code: string, verifier: string) {
  const res = await fetch(`${API}/v1/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic() },
    body: new URLSearchParams({ client_id: figmaClient().id, client_secret: figmaClient().secret, redirect_uri: redirectUri(), code, grant_type: "authorization_code", code_verifier: verifier }),
  });
  if (!res.ok) throw new Error(`Figma token exchange failed (${res.status}): ${await res.text()}`);
  return res.json() as Promise<{ access_token: string; refresh_token: string; expires_in: string | number; user_id_string?: string }>;
}

async function refresh(userId: string, refreshToken: string) {
  const res = await fetch(`${API}/v1/oauth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic() },
    body: new URLSearchParams({ client_id: figmaClient().id, client_secret: figmaClient().secret, refresh_token: refreshToken }),
  });
  if (!res.ok) throw new FigmaAuthError("Your Figma connection expired. Reconnect Figma from the library.");
  const j = await res.json();
  const exp = new Date(Date.now() + Number(j.expires_in || 0) * 1000);
  await q(`update users set figma_access = $2, figma_expires_at = $3 where id = $1`, [userId, encrypt(j.access_token), exp]);
  return j.access_token as string;
}

export class FigmaAuthError extends Error {}
export class FigmaRateLimit extends Error { constructor(public retryAfter: number) { super("Figma rate limit"); } }

/** Returns a valid access token for this user, refreshing it when it is close to expiry. */
export async function tokenFor(userId: string) {
  const [u] = await q<any>(`select figma_access, figma_refresh, figma_expires_at from users where id = $1`, [userId]);
  if (!u?.figma_access) throw new FigmaAuthError("Figma isn't connected for this account.");
  const expires = u.figma_expires_at ? new Date(u.figma_expires_at).getTime() : 0;
  if (expires && expires - Date.now() < 24 * 3600 * 1000 && u.figma_refresh) return refresh(userId, decrypt(u.figma_refresh));
  return decrypt(u.figma_access);
}

export async function figmaGet<T = any>(token: string, path: string): Promise<T> {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 429) throw new FigmaRateLimit(Number(res.headers.get("retry-after") || 30));
  if (res.status === 403 || res.status === 404) {
    throw new Error(res.status === 404 ? "Figma file not found. Check the link." : "No access to this Figma file with the connected account.");
  }
  if (!res.ok) throw new Error(`Figma API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

export async function figmaMe(token: string) {
  return figmaGet<{ id: string; handle: string; email: string; img_url: string }>(token, "/v1/me");
}

/** Pages + basic info, without the heavy node tree. */
export async function fileOutline(token: string, key: string) {
  const j = await figmaGet<any>(token, `/v1/files/${key}?depth=1`);
  return {
    name: String(j.name || ""),
    lastModified: String(j.lastModified || ""),
    thumbnailUrl: String(j.thumbnailUrl || ""),
    pages: (j.document?.children || []).map((p: any) => ({ id: String(p.id), name: String(p.name || "") })),
  };
}

const KEEP = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "GROUP", "SECTION"]);
const MAX_FRAMES = 150;

export type RawFrame = { id: string; name: string; type: string; section: string; w: number; h: number; texts: string[] };

function collectTexts(node: any, out: string[], budget: { len: number }) {
  if (out.length >= 30 || budget.len > 700) return;
  if (node.type === "TEXT" && typeof node.characters === "string") {
    let c = node.characters.replace(/\s+/g, " ").trim();
    if (c) {
      if (c.length > 140) c = c.slice(0, 140) + "…";
      if (!out.includes(c)) { out.push(c); budget.len += c.length; }
    }
  }
  for (const ch of node.children || []) collectTexts(ch, out, budget);
}
function toFrame(n: any, section: string): RawFrame {
  const texts: string[] = [];
  collectTexts(n, texts, { len: 0 });
  const bb = n.absoluteBoundingBox || {};
  return { id: String(n.id), name: String(n.name || ""), type: String(n.type), section, w: Math.round(bb.width || 0), h: Math.round(bb.height || 0), texts };
}

/** Reads one page: top-level frames (sections expanded) with their text. View access is enough. */
export async function readPage(token: string, key: string, pageId: string) {
  const j = await figmaGet<any>(token, `/v1/files/${key}/nodes?ids=${encodeURIComponent(pageId)}`);
  const doc = j.nodes?.[pageId]?.document;
  const frames: RawFrame[] = [], notes: string[] = [];
  for (const n of doc?.children || []) {
    if (frames.length >= MAX_FRAMES) break;
    if (n.type === "SECTION") {
      const kids = (n.children || []).filter((c: any) => KEEP.has(c.type) && c.type !== "SECTION");
      if (!kids.length) frames.push(toFrame(n, ""));
      else for (const c of kids) { if (frames.length < MAX_FRAMES) frames.push(toFrame(c, String(n.name || ""))); }
    } else if (KEEP.has(n.type)) frames.push(toFrame(n, ""));
    else if (n.type === "TEXT" && notes.length < 20 && n.characters) notes.push(String(n.characters).replace(/\s+/g, " ").trim().slice(0, 160));
  }
  return { frames, notes };
}

/** PNG render URLs for nodes (short-lived URLs from Figma). */
export async function renderUrls(token: string, key: string, ids: string[], scale = 0.5) {
  const j = await figmaGet<any>(token, `/v1/images/${key}?ids=${encodeURIComponent(ids.join(","))}&format=png&scale=${scale}`);
  return (j.images || {}) as Record<string, string | null>;
}
