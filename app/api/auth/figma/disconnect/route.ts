import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized } from "@/lib/http";

export async function POST() {
  const user = await requireUser(); if (!user) return unauthorized();
  await q(`update users set figma_access = null, figma_refresh = null, figma_expires_at = null where id = $1`, [user.id]);
  return json({ ok: true });
}
