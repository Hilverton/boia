import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { verifySession } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { createClient } from "@/lib/supabase/server";

import { approveAuthorizationAction, denyAuthorizationAction } from "./actions";

export const metadata = { title: "Autorizar acesso · Palette Studio" };

const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

const buttonBase =
  "w-full rounded-xl py-2.5 text-sm font-semibold transition-colors";
const primaryButton = `${buttonBase} bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C]`;
const secondaryButton = `${buttonBase} border border-[#4A4A4A] text-[#EDEDED] hover:bg-[#2E2E2E]`;

type PageProps = {
  searchParams: Promise<{
    authorization_id?: string | string[];
    erro?: string | string[];
  }>;
};

function ConsentShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        <span className="text-2xl font-bold text-[#3ECF8E]">Palette Studio</span>
      </div>
      <section className="w-full max-w-[420px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl">
        {children}
      </section>
    </main>
  );
}

function InvalidRequest() {
  return (
    <ConsentShell>
      <h1 className="text-lg font-bold text-[#FFFFFF]">Autorização indisponível</h1>
      <div
        role="alert"
        className="mt-4 rounded-xl border border-[#F97066]/40 bg-[#F97066]/10 px-3.5 py-2.5 text-xs text-[#F97066]"
      >
        Esta solicitação de autorização é inválida ou expirou. Volte ao aplicativo e tente
        novamente.
      </div>
    </ConsentShell>
  );
}

function ConsentLoading() {
  return (
    <ConsentShell>
      <p className="text-sm text-[#8F8F8F]">Carregando…</p>
    </ConsentShell>
  );
}

export default function OAuthConsentPage(props: PageProps) {
  // cookies() (verifySession e cliente do Supabase) e searchParams só podem ser lidos atrás de Suspense.
  return (
    <Suspense fallback={<ConsentLoading />}>
      <ConsentContent {...props} />
    </Suspense>
  );
}

async function ConsentContent({ searchParams }: PageProps) {
  // Optar pelo tempo de requisição antes da checagem de sessão: a expiração do token lê o relógio.
  await connection();
  await verifySession();

  const params = await searchParams;
  const rawId = params.authorization_id;
  const authorizationId =
    typeof rawId === "string" && AUTHORIZATION_ID.test(rawId) ? rawId : null;
  if (!authorizationId) return <InvalidRequest />;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error) {
    logError("oauth consent: details failed", error);
    return <InvalidRequest />;
  }

  // Consentimento anterior: o Supabase devolve só o redirect de volta ao cliente.
  if ("redirect_url" in data) redirect(data.redirect_url);

  const scopes = data.scope.split(" ").filter(Boolean);
  const failed = params.erro !== undefined;

  return (
    <ConsentShell>
      <h1 className="text-lg font-bold text-[#FFFFFF]">Autorizar acesso</h1>
      <p className="mt-1 text-xs text-[#8F8F8F]">
        Um aplicativo pede permissão para usar sua conta Palette Studio.
      </p>

      {failed && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-[#F97066]/40 bg-[#F97066]/10 px-3.5 py-2.5 text-xs text-[#F97066]"
        >
          Não foi possível concluir a autorização. Tente novamente.
        </div>
      )}

      <dl className="mt-6 space-y-4">
        <div>
          <dt className="text-xs font-medium text-[#B5B5B5]">Aplicativo</dt>
          <dd className="mt-1 text-sm text-[#EDEDED]">{data.client.name}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[#B5B5B5]">Endereço de retorno</dt>
          <dd className="mt-1 break-all text-sm text-[#EDEDED]">{data.redirect_uri}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[#B5B5B5]">Permissões solicitadas</dt>
          <dd className="mt-1 text-sm text-[#EDEDED]">
            {scopes.length > 0 ? (
              <ul className="list-inside list-disc space-y-0.5">
                {scopes.map((scope) => (
                  <li key={scope}>{scope}</li>
                ))}
              </ul>
            ) : (
              "Nenhuma permissão específica."
            )}
          </dd>
        </div>
      </dl>

      <p className="mt-4 text-xs text-[#8F8F8F]">
        Este acesso permite ver e alterar seus projetos, elementos e gerações no Palette Studio.
      </p>

      <div className="mt-8 grid grid-cols-2 gap-3">
        <form action={denyAuthorizationAction}>
          <input type="hidden" name="authorization_id" value={authorizationId} />
          <button type="submit" className={secondaryButton}>
            Negar
          </button>
        </form>
        <form action={approveAuthorizationAction}>
          <input type="hidden" name="authorization_id" value={authorizationId} />
          <button type="submit" className={primaryButton}>
            Autorizar
          </button>
        </form>
      </div>
    </ConsentShell>
  );
}
