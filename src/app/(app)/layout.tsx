import { connection } from "next/server";
import { Suspense } from "react";

import { UserProvider } from "@/components/auth/UserProvider";
import { verifySession } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";

// Second line of defense behind src/proxy.ts: verifies the session on the auth
// server and loads the profile (RLS: a user reads only their own row).
async function AuthGate({ children }: { children: React.ReactNode }) {
  // The session check reads the clock (token expiry). Opting into request time first keeps
  // that Date.now() out of the prerender, which Cache Components would otherwise reject.
  await connection();

  const { userId, email } = await verifySession();

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("users")
    .select("name")
    .eq("id", userId)
    .maybeSingle();

  const address = email ?? "";
  const name = profile?.name || address.split("@")[0] || "Conta";

  return <UserProvider user={{ name, email: address }}>{children}</UserProvider>;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // cookies() (used by the Supabase client) must run behind a Suspense boundary.
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <AuthGate>{children}</AuthGate>
    </Suspense>
  );
}
