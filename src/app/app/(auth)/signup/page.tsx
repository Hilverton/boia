import { Suspense } from "react";
import type { Metadata } from "next";

import { SignupForm } from "@/components/auth/SignupForm";
import { validNextPath } from "@/lib/auth-routes";
import { authSignupMessages } from "@/i18n/messages/app-auth-signup";
import { getMessages } from "@/i18n/server";

// Dynamic: the locale comes from the request. The (auth) layout reads it under Suspense too.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getMessages(authSignupMessages);
  return { title: t.pageTitle };
}

async function SignupContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return <SignupForm next={validNextPath(next)} />;
}

// searchParams só é lido dentro do Suspense, para a navegação não bloquear.
export default function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  return (
    <Suspense>
      <SignupContent searchParams={searchParams} />
    </Suspense>
  );
}
