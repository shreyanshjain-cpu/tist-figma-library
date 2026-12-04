import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { json, unauthorized } from "@/lib/http";

export const dynamic = "force-dynamic";

// Everyone who has signed in, newest activity first.
export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  const people = await q<any>(`
    select u.email, u.name, u.image, u.figma_handle, (u.figma_access is not null) as figma_connected,
           u.created_at, coalesce(u.last_seen_at, u.created_at) as last_seen_at,
           (select count(*)::int from files f where f.added_by = u.id) as files_added
    from users u
    order by coalesce(u.last_seen_at, u.created_at) desc`);
  return json({ people });
}
