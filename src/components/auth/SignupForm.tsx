"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { signup, type SignupState } from "@/actions/auth";
import { useMessages } from "@/i18n/client";
import { authSignupMessages } from "@/i18n/messages/app-auth-signup";
import { authPathWith } from "@/lib/auth-routes";

import { authStyles } from "./styles";

export function SignupForm({ next = null }: {
  /** Validated project path to return to once the account has a session (see validNextPath). */
  next?: string | null;
}) {
  const t = useMessages(authSignupMessages);
  const [state, formAction, isPending] = useActionState<SignupState, FormData>(
    signup,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  if (state.emailSent) {
    return (
      <div role="status" className={authStyles.box}>
        <h1 className={authStyles.title}>{t.checkEmailTitle}</h1>
        <p className={authStyles.subtitle}>{t.checkEmailBody}</p>
        <p className={authStyles.footer}>
          <Link href={authPathWith("/app/login", next)} className={authStyles.link}>
            {t.signIn}
          </Link>
        </p>
      </div>
    );
  }

  const nameError = state.fieldErrors?.name;
  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;

  return (
    <div className={authStyles.box}>
      <h1 className={authStyles.title}>{t.title}</h1>
      <p className={authStyles.subtitle}>
        {t.subtitle}
      </p>

      <form action={formAction} className="mt-8 space-y-5">
        {next && <input type="hidden" name="next" value={next} />}
        <div>
          <label
            htmlFor="name"
            className={authStyles.label}
          >
            {t.nameLabel}
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            placeholder={t.namePlaceholder}
            defaultValue={state.values?.name ?? ""}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? "name-error" : undefined}
            className={authStyles.input}
          />
          {nameError && (
            <p id="name-error" className={authStyles.fieldError}>
              {nameError}
            </p>
          )}
        </div>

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
              autoComplete="new-password"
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
          <p className={authStyles.help}>
            {t.passwordHelp}
          </p>
        </div>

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
        {t.hasAccount}{" "}
        <Link href={authPathWith("/app/login", next)} className={authStyles.link}>
          {t.signIn}
        </Link>
      </p>
    </div>
  );
}
