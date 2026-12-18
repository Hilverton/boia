"use client";

import { Suspense, useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { login } from "@/actions/auth";
import type { AuthFormState } from "@/lib/validation";

const inputClass =
  "w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-sm text-[#EDEDED] placeholder:text-[#666666] focus:border-[#3ECF8E] focus:outline-none";

// Destino de retorno (`?next=`). O servidor valida o valor antes de usá-lo.
function NextField() {
  const next = useSearchParams().get("next") ?? "";
  return <input type="hidden" name="next" value={next} />;
}

export function LoginForm() {
  const [state, formAction, isPending] = useActionState<AuthFormState, FormData>(
    login,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;

  return (
    <div className="w-full max-w-[420px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl">
      <h1 className="text-lg font-bold text-[#FFFFFF]">Entrar</h1>
      <p className="mt-1 text-xs text-[#8F8F8F]">Acesse seu estúdio.</p>

      <form action={formAction} className="mt-6 space-y-4">
        <Suspense fallback={null}>
          <NextField />
        </Suspense>
        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-xs font-medium text-[#B5B5B5]"
          >
            E-mail
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="voce@exemplo.com"
            defaultValue={state.values?.email ?? ""}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? "email-error" : undefined}
            className={inputClass}
          />
          {emailError && (
            <p id="email-error" className="mt-1.5 text-xs text-[#F97066]">
              {emailError}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="password"
            className="mb-1.5 block text-xs font-medium text-[#B5B5B5]"
          >
            Senha
          </label>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              placeholder="••••••••"
              aria-invalid={!!passwordError}
              aria-describedby={passwordError ? "password-error" : undefined}
              className={`${inputClass} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8F8F8F] hover:text-[#EDEDED] focus:outline-none"
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {passwordError && (
            <p id="password-error" className="mt-1.5 text-xs text-[#F97066]">
              {passwordError}
            </p>
          )}
        </div>

        {state.error && (
          <div
            role="alert"
            className="rounded-xl border border-[#F97066]/40 bg-[#F97066]/10 px-3.5 py-2.5 text-xs text-[#F97066]"
          >
            {state.error}
          </div>
        )}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-xl bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C] font-semibold py-2.5 disabled:opacity-60 transition-colors"
        >
          {isPending ? "Entrando…" : "Entrar"}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-[#8F8F8F]">
        Não tem conta?{" "}
        <Link href="/signup" className="text-[#24B47E] hover:underline">
          Criar conta
        </Link>
      </p>
    </div>
  );
}
