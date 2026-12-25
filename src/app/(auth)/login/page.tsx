import type { Metadata } from "next";

import { LoginForm } from "@/components/auth/LoginForm";
import { loginNotice } from "@/lib/auth-confirm";
import { authLoginMessages } from "@/i18n/messages/app-auth-login";
import { getMessages } from "@/i18n/server";

// Dynamic: the locale comes from the request. The (auth) layout reads it under Suspense too.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getMessages(authLoginMessages);
  return { title: t.pageTitle };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { notice } = await searchParams;
  return <LoginForm notice={loginNotice(notice)} />;
}
