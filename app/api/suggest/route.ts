import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { suggest } from "@/lib/search";
import { json, unauthorized } from "@/lib/http";

export async function GET(req: NextRequest) {
  if (!(await requireUser())) return unauthorized();
  return json(await suggest(req.nextUrl.searchParams.get("q") || ""));
}
