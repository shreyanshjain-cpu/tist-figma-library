import { NextRequest } from "next/server";
import { put } from "@vercel/blob";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { renderUrls, tokenFor, FigmaAuthError } from "@/lib/figma";
import { json, unauthorized } from "@/lib/http";

// Renders one frame to PNG with the viewer's Figma access (falls back to whoever indexed the file) and caches it.
export async function POST(req: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { key, frameId } = await req.json().catch(() => ({}));
  if (!key || !frameId) return json({ error: "Missing frame" }, 400);
  const [hit] = await q<any>(`select url from thumbs where file_key = $1 and frame_id = $2`, [key, frameId]);
  if (hit?.url) return json({ url: hit.url });
  const [f] = await q<any>(`select indexed_with from files where key = $1`, [key]);
  let token: string | null = null;
  for (const uid of [user.id, f?.indexed_with].filter(Boolean)) { try { token = await tokenFor(uid); break; } catch {} }
  if (!token) return json({ error: "Connect your Figma account to load previews." }, 400);
  try {
    const urls = await renderUrls(token, key, [frameId], 0.6);
    const src = urls[frameId];
    if (!src) return json({ error: "Figma returned no image for this frame." }, 502);
    let url = src;
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const img = await fetch(src); const blob = await img.blob();
      url = (await put(`previews/${key}/${frameId.replace(/[^0-9a-zA-Z-]/g, "_")}.png`, blob, { access: "public", addRandomSuffix: true, contentType: "image/png" })).url;
      await q(`insert into thumbs(file_key, frame_id, url) values ($1,$2,$3) on conflict (file_key, frame_id) do update set url = excluded.url`, [key, frameId, url]);
    }
    return json({ url });
  } catch (e: any) {
    return json({ error: e instanceof FigmaAuthError ? e.message : String(e?.message || e) }, 502);
  }
}
