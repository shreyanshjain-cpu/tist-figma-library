import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized, kickWorker } from "@/lib/http";
import { parseFigmaUrl } from "@/lib/format";
import { enqueue } from "@/lib/indexer";

export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  const files = await q<any>(`select f.key, f.kind, f.url, f.name, f.title, f.brand, f.campaign, f.category, f.status, f.step, f.error, f.page_count, f.frame_count,
      f.cover_url, f.added_at, f.updated_at, u.name as added_by_name
    from files f left join users u on u.id = f.added_by order by f.updated_at desc`);
  return json({ files });
}

export async function POST(req: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const [u] = await q<any>(`select figma_access is not null as ok from users where id = $1`, [user.id]);
  if (!u?.ok) return json({ error: "Connect your Figma account first." }, 400);
  const body = await req.json().catch(() => ({}));
  const links: string[] = Array.isArray(body.links) ? body.links : [];
  const hint = String(body.hint || "").slice(0, 300);
  const added: string[] = [], skipped: string[] = [];
  for (const l of links.slice(0, 20)) {
    const p = parseFigmaUrl(l);
    if (!p) { skipped.push(l); continue; }
    await q(`insert into files(key, url, kind, name, hint, added_by, status, step) values ($1,$2,$3,$4,$5,$6,'queued','Waiting to start')
             on conflict (key) do update set status = 'queued', step = 'Waiting to start', error = '', hint = coalesce(nullif($5,''), files.hint), updated_at = now()`,
      [p.key, p.url, p.kind, p.name || p.key, hint, user.id]);
    await enqueue(p.key, user.id);
    added.push(p.key);
  }
  if (added.length) kickWorker();
  return json({ added, skipped });
}
