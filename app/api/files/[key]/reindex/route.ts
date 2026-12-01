import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized, kickWorker } from "@/lib/http";
import { enqueue } from "@/lib/indexer";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { key } = await ctx.params;
  const [u] = await q<any>(`select figma_access is not null as ok from users where id = $1`, [user.id]);
  if (!u?.ok) return json({ error: "Connect your Figma account first." }, 400);
  await q(`update files set status = 'queued', step = 'Waiting to start', error = '', updated_at = now() where key = $1`, [key]);
  await enqueue(key, user.id); // re-read with this person's Figma access
  kickWorker(key);
  return json({ ok: true });
}
