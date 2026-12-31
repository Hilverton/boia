import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { authStyles } from "@/components/auth/styles";
import { authConfirmMessages } from "@/i18n/messages/app-auth-confirm";
import { getMessages } from "@/i18n/server";
import {
  CONFIRM_FAILED_NOTICE,
  CONFIRM_PATH,
  HOME_PATH,
  LOGIN_PATH,
  parseConfirmParams,
} from "@/lib/auth-confirm";
import { createClient } from "@/lib/supabase/server";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Review({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["token_hash", "type"]) {
    const value = query[key];
    if (typeof value === "string") params.set(key, value);
  }
  const input = parseConfirmParams(params);
  if (input.kind !== "otp") redirect(`${LOGIN_PATH}?notice=${CONFIRM_FAILED_NOTICE}`);

  const t = await getMessages(authConfirmMessages);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;

  return (
    <div className={authStyles.box}>
      <h1 className={authStyles.title}>{t.title}</h1>
      <p className={authStyles.subtitle}>{t.text}</p>
      {/* Formulário nativo: o navegador manda o Origin que o POST exige. */}
      <form method="post" action={CONFIRM_PATH} className="mt-8 space-y-5">
        <input type="hidden" name="token_hash" value={input.tokenHash} />
        <input type="hidden" name="type" value={input.type} />
        {user && (
          <div className={authStyles.alert}>
            <p>{t.signedIn(user.email ?? user.id)}</p>
            <label className="mt-3 flex items-start gap-2">
              <input type="checkbox" name="replace" value={user.id} required className="mt-1" />
              <span>{t.replace}</span>
            </label>
          </div>
        )}
        <button type="submit" className={authStyles.submit}>
          {t.confirm}
        </button>
      </form>
      <p className={authStyles.footer}>
        <Link href={HOME_PATH} className={authStyles.link}>
          {t.cancel}
        </Link>
      </p>
    </div>
  );
}

/** Pede um clique antes de um link com `token_hash` criar (ou trocar) a sessão. */
export default function ConfirmReviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-20">
      <Suspense>
        <Review searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
