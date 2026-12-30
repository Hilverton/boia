import { Suspense } from "react";

import { SignupForm } from "@/components/auth/SignupForm";
import { validNextPath } from "@/lib/auth-routes";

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
