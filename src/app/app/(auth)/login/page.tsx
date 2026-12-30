import { Suspense } from "react";

import { LoginForm } from "@/components/auth/LoginForm";
import { loginNotice } from "@/lib/auth-confirm";
import { validNextPath } from "@/lib/auth-routes";

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[]; next?: string | string[] }>;
}) {
  const { notice, next } = await searchParams;
  return <LoginForm notice={loginNotice(notice)} next={validNextPath(next)} />;
}

// searchParams só é lido dentro do Suspense, para a navegação não bloquear.
export default function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[]; next?: string | string[] }> }) {
  return (
    <Suspense>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}
