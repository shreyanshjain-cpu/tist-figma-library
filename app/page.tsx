import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import LibraryApp from "@/components/LibraryApp";

export default async function Home() {
  const user = await requireUser();
  if (!user) redirect("/login");
  return <LibraryApp user={user} />;
}
