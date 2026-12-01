import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { q } from "./db";

const DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || "tistmedia.in").toLowerCase();

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: [Google({ authorization: { params: { hd: DOMAIN, prompt: "select_account" } } })],
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt" },
  callbacks: {
    // Only verified @tistmedia.in Google accounts may sign in.
    signIn({ profile }) {
      const email = String(profile?.email || "").toLowerCase();
      return !!profile?.email_verified && email.endsWith("@" + DOMAIN);
    },
    async jwt({ token, profile }) {
      if (profile?.email) {
        const email = String(profile.email).toLowerCase();
        const rows = await q<{ id: string }>(
          `insert into users(id, email, name, image) values ($1, $2, $3, $4)
           on conflict (email) do update set name = excluded.name, image = excluded.image
           returning id`,
          [crypto.randomUUID(), email, profile.name || "", (profile as any).picture || ""]);
        token.uid = rows[0].id;
      }
      return token;
    },
    session({ session, token }) {
      (session.user as any).id = token.uid;
      return session;
    },
  },
});

export async function requireUser() {
  const s = await auth();
  const id = (s?.user as any)?.id as string | undefined;
  if (!s || !id) return null;
  return { id, email: s.user?.email || "", name: s.user?.name || "", image: s.user?.image || "" };
}
