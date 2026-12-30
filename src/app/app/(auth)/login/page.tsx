import { Suspense } from "react";
import type { Metadata } from "next";

import { LoginForm } from "@/components/auth/LoginForm";
import { loginNotice } from "@/lib/auth-confirm";
import { validNextPath } from "@/lib/auth-routes";
import { safeNextPath } from "@/lib/safe-next";
import { authLoginMessages } from "@/i18n/messages/app-auth-login";
import { getMessages } from "@/i18n/server";

// Dynamic: the locale comes from the request. The (auth) layout reads it under Suspense too.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getMessages(authLoginMessages);
  return { title: t.pageTitle };
}

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[]; next?: string | string[] }>;
}) {
  const { notice, next } = await searchParams;
  const nextValue = typeof next === "string" ? next : null;
  return (
    <LoginForm
      notice={loginNotice(notice)}
      next={safeNextPath(nextValue) ?? validNextPath(next)}
    />
  );
}

// searchParams só é lido dentro do Suspense, para a navegação não bloquear.
export default function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[]; next?: string | string[] }> }) {
  return (
    <Suspense>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}
