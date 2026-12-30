"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { login } from "@/actions/auth";
import { useMessages } from "@/i18n/client";
import { authLoginMessages } from "@/i18n/messages/app-auth-login";
import type { AuthFormState } from "@/lib/validation";
import { CONFIRM_FAILED_NOTICE } from "@/lib/auth-confirm";
import { authPathWith } from "@/lib/auth-routes";

import { authStyles } from "./styles";

export function LoginForm({
  notice = null,
  next = null,
}: {
  notice?: typeof CONFIRM_FAILED_NOTICE | null;
  /** Validated project path, or the OAuth consent screen, to return to after login. */
  next?: string | null;
}) {
  const t = useMessages(authLoginMessages);
  const [state, formAction, isPending] = useActionState<AuthFormState, FormData>(
    login,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;

  return (
    <div className={authStyles.box}>
      <h1 className={authStyles.title}>{t.title}</h1>
      <p className={authStyles.subtitle}>{t.subtitle}</p>

      <form action={formAction} className="mt-8 space-y-5">
        {next && <input type="hidden" name="next" value={next} />}
        <div>
          <label
            htmlFor="email"
            className={authStyles.label}
          >
            {t.emailLabel}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder={t.emailPlaceholder}
            defaultValue={state.values?.email ?? ""}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? "email-error" : undefined}
            className={authStyles.input}
          />
          {emailError && (
            <p id="email-error" className={authStyles.fieldError}>
              {emailError}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="password"
            className={authStyles.label}
          >
            {t.passwordLabel}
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
              className={`${authStyles.input} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? t.hidePassword : t.showPassword}
              className={authStyles.eye}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {passwordError && (
            <p id="password-error" className={authStyles.fieldError}>
              {passwordError}
            </p>
          )}
        </div>

        {notice === CONFIRM_FAILED_NOTICE && !state.error && (
          <div
            role="alert"
            className={authStyles.alert}
          >
            {t.confirmFailed}
          </div>
        )}

        {state.error && (
          <div
            role="alert"
            className={authStyles.alert}
          >
            {state.error}
          </div>
        )}

        <button
          type="submit"
          disabled={isPending}
          className={authStyles.submit}
        >
          {isPending ? t.submitting : t.submit}
        </button>
      </form>

      <p className={authStyles.footer}>
        {t.noAccount}{" "}
        <Link href={authPathWith("/app/signup", next)} className={authStyles.link}>
          {t.createAccount}
        </Link>
      </p>
    </div>
  );
}
