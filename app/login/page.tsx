import { redirect } from "next/navigation";
import { auth, signIn } from "@/lib/auth";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await auth();
  if (session?.user) redirect("/");
  const { error } = await searchParams;
  const domain = process.env.ALLOWED_EMAIL_DOMAIN || "tistmedia.in";
  return (
    <main className="login">
      <div className="box">
        <div style={{ fontSize: 40 }}>🌻</div>
        <h1>TIST Figma Library</h1>
        <p>Sign in with your @{domain} Google account.</p>
        <form action={async () => { "use server"; await signIn("google", { redirectTo: "/" }); }}>
          <button className="btn primary" style={{ width: "100%", justifyContent: "center", height: 46 }} type="submit">Continue with Google</button>
        </form>
        {error ? <div className="err">{error === "AccessDenied" ? `Only @${domain} accounts can sign in.` : "Sign-in didn't work. Please try again."}</div> : null}
      </div>
    </main>
  );
}
