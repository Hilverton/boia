"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { signup } from "@/actions/auth";
import type { AuthFormState } from "@/lib/validation";

const inputClass =
  "w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-sm text-[#EDEDED] placeholder:text-[#666666] focus:border-[#3ECF8E] focus:outline-none";

export function SignupForm() {
  const [state, formAction, isPending] = useActionState<AuthFormState, FormData>(
    signup,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  const nameError = state.fieldErrors?.name;
  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;

  return (
    <div className="w-full max-w-[420px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl">
      <h1 className="text-lg font-bold text-[#FFFFFF]">Criar conta</h1>
      <p className="mt-1 text-xs text-[#8F8F8F]">
        Use sua própria chave Runware e pague o preço real de cada geração.
      </p>

      <form action={formAction} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="name"
            className="mb-1.5 block text-xs font-medium text-[#B5B5B5]"
          >
            Nome
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            placeholder="Seu nome"
            defaultValue={state.values?.name ?? ""}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? "name-error" : undefined}
            className={inputClass}
          />
          {nameError && (
            <p id="name-error" className="mt-1.5 text-xs text-[#F97066]">
              {nameError}
            </p>
          )}
        </div>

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
              autoComplete="new-password"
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
          <p className="mt-1.5 text-xs text-[#8F8F8F]">
            Mínimo de 8 caracteres, com letra, número e caractere especial.
          </p>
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
          {isPending ? "Criando conta…" : "Criar conta"}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-[#8F8F8F]">
        Já tem conta?{" "}
        <Link href="/login" className="text-[#24B47E] hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
