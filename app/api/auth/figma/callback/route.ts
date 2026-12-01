import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { exchangeCode, figmaMe, appUrl } from "@/lib/figma";
import { q } from "@/lib/db";

export async function GET(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.redirect(appUrl() + "/login");
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  const expected = req.cookies.get("figma_oauth_state")?.value;
  const verifier = req.cookies.get("figma_oauth_verifier")?.value || "";
  const back = (msg: string) => NextResponse.redirect(appUrl() + "/?figma=" + encodeURIComponent(msg));
  if (!code || !state || state !== expected) return back("state");
  try {
    const t = await exchangeCode(code, verifier); // must happen within 30s of the redirect
    const me = await figmaMe(t.access_token).catch(() => null);
    const exp = new Date(Date.now() + Number(t.expires_in || 0) * 1000);
    await q(`update users set figma_user_id = $2, figma_handle = $3, figma_email = $4, figma_access = $5, figma_refresh = $6, figma_expires_at = $7 where id = $1`,
      [user.id, t.user_id_string || me?.id || "", me?.handle || "", me?.email || "", encrypt(t.access_token), encrypt(t.refresh_token), exp]);
    const res = back("connected");
    res.cookies.delete("figma_oauth_state"); res.cookies.delete("figma_oauth_verifier");
    return res;
  } catch (e) {
    console.error("figma callback", e);
    return back("error");
  }
}
