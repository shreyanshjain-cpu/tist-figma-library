import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized } from "@/lib/http";

export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  await q(`update users set last_seen_at = now() where id = $1`, [user.id]);
  const [u] = await q<any>(`select email, name, image, figma_handle, figma_email, (figma_access is not null) as figma_connected from users where id = $1`, [user.id]);
  return json({ id: user.id, email: u?.email || user.email, name: u?.name || user.name, image: u?.image || "", figma: { connected: !!u?.figma_connected, handle: u?.figma_handle || "", email: u?.figma_email || "" } });
}
