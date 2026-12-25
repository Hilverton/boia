import type { Metadata } from "next";

import { SignupForm } from "@/components/auth/SignupForm";
import { authSignupMessages } from "@/i18n/messages/app-auth-signup";
import { getMessages } from "@/i18n/server";

// Dynamic: the locale comes from the request. The (auth) layout reads it under Suspense too.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getMessages(authSignupMessages);
  return { title: t.pageTitle };
}

export default function SignupPage() {
  return <SignupForm />;
}
