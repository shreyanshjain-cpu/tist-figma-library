import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { searchLibrary } from "@/lib/search";
import { json, unauthorized } from "@/lib/http";

export async function GET(req: NextRequest) {
  if (!(await requireUser())) return unauthorized();
  const s = req.nextUrl.searchParams;
  return json(await searchLibrary({ q: s.get("q") || "", format: s.get("format") || "", kind: s.get("kind") || "", cat: s.get("cat") || "", brand: s.get("brand") || "" }));
}
