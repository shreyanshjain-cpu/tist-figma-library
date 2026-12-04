import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { randomUrlSafe, sha256url } from "@/lib/crypto";
import { FIGMA_SCOPES, redirectUri, appUrl } from "@/lib/figma";

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.redirect(appUrl() + "/login");
  const state = randomUrlSafe(24), verifier = randomUrlSafe(48);
  const url = new URL("https://www.figma.com/oauth");
  url.search = new URLSearchParams({
    client_id: (process.env.FIGMA_CLIENT_ID || "").trim(), redirect_uri: redirectUri(), scope: FIGMA_SCOPES.join(" "),
    state, response_type: "code", code_challenge: sha256url(verifier), code_challenge_method: "S256",
  }).toString();
  const res = NextResponse.redirect(url.toString());
  const opts = { httpOnly: true, secure: appUrl().startsWith("https"), sameSite: "lax" as const, path: "/", maxAge: 600 };
  res.cookies.set("figma_oauth_state", state, opts);
  res.cookies.set("figma_oauth_verifier", verifier, opts);
  return res;
}
