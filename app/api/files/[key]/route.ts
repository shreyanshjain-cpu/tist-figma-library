import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized } from "@/lib/http";
import { CATEGORIES } from "@/lib/format";

type Ctx = { params: Promise<{ key: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { key } = await ctx.params;
  const [file] = await q<any>(`select f.*, u.name as added_by_name from files f left join users u on u.id = f.added_by where f.key = $1`, [key]);
  if (!file) return json({ error: "Not found" }, 404);
  const pages = await q<any>(`select page_id, name, ord, summary, purpose, notes, frame_count from pages where file_key = $1 order by ord`, [key]);
  const frames = await q<any>(`select fr.page_id, fr.frame_id, fr.name, fr.type, fr.section, fr.w, fr.h, fr.format, fr.texts, fr.descr, fr.keywords, t.url as thumb
     from frames fr left join thumbs t on t.file_key = fr.file_key and t.frame_id = fr.frame_id where fr.file_key = $1 order by fr.ord`, [key]);
  return json({ file, pages: pages.map(p => ({ ...p, frames: frames.filter(f => f.page_id === p.page_id) })) });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { key } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  if (typeof b.notes === "string") {
    await q(`update files set notes = $2, notes_at = now() where key = $1`, [key, b.notes.slice(0, 4000)]);
  } else {
    const tags = Array.isArray(b.tags) ? b.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 20) : [];
    await q(`update files set title = $2, brand = $3, campaign = $4, category = $5, tags = $6, edited_at = now() where key = $1`,
      [key, String(b.title || "").slice(0, 140), String(b.brand || "").slice(0, 80), String(b.campaign || "").slice(0, 120),
       CATEGORIES.includes(b.category) ? b.category : "Other", JSON.stringify(tags)]);
  }
  return json({ ok: true });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { key } = await ctx.params;
  await q(`update jobs set status = 'cancelled' where file_key = $1 and status in ('queued','running')`, [key]);
  await q(`delete from files where key = $1`, [key]);
  return json({ ok: true });
}
