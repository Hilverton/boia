"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { ZodError } from "zod";

import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import { loginSchema, signupSchema } from "@/lib/validation";
import type { AuthFormState } from "@/lib/validation";

const LOGIN_ERROR = "E-mail ou senha incorretos.";
const SIGNUP_ERROR =
  "Não foi possível criar a conta. Verifique os dados e tente novamente.";
const RATE_LIMIT_ERROR =
  "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
const SERVICE_ERROR =
  "Serviço indisponível no momento. Tente novamente em instantes.";
const SIGNUP_PASSWORD_WEAK =
  "A senha deve ter no mínimo 8 caracteres, com letra, número e caractere especial.";
const NO_SESSION_ERROR =
  "Conta criada, mas não foi possível iniciar a sessão. Entre pela tela de login.";

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function formValues(formData: FormData): { name: string; email: string } {
  return {
    name: formString(formData, "name"),
    email: formString(formData, "email"),
  };
}

function firstFieldErrors(
  error: ZodError
): NonNullable<AuthFormState["fieldErrors"]> {
  const fieldErrors: NonNullable<AuthFormState["fieldErrors"]> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (field !== "name" && field !== "email" && field !== "password") {
      continue;
    }
    if (fieldErrors[field] === undefined) {
      fieldErrors[field] = issue.message;
    }
  }
  return fieldErrors;
}

function isServiceFailure(error: { status?: number; code?: string }): boolean {
  return (
    isAuthRetryableFetchError(error as Parameters<typeof isAuthRetryableFetchError>[0]) ||
    (error.status ?? 0) >= 500
  );
}

function isRateLimit(error: { status?: number; code?: string }): boolean {
  return (
    error.status === 429 ||
    error.code === "over_request_rate_limit" ||
    error.code === "over_email_send_rate_limit"
  );
}

export async function signup(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = signupSchema.safeParse({
    name: formString(formData, "name"),
    email: formString(formData, "email"),
    password: formString(formData, "password"),
  });
  const values = formValues(formData);

  if (!parsed.success) {
    return { fieldErrors: firstFieldErrors(parsed.error), values };
  }

  const { name, email, password } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });

  if (error) {
    if (error.code === "weak_password") {
      return { fieldErrors: { password: SIGNUP_PASSWORD_WEAK }, values };
    }
    if (isServiceFailure(error)) {
      // Log only code/status: never the e-mail, password or error message.
      console.error("signup: auth service failure", error.code, error.status);
      return { error: SERVICE_ERROR, values };
    }
    return {
      error: isRateLimit(error) ? RATE_LIMIT_ERROR : SIGNUP_ERROR,
      values,
    };
  }

  if (!data.session) {
    return { error: NO_SESSION_ERROR, values };
  }

  redirect("/");
}

export async function login(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = loginSchema.safeParse({
    email: formString(formData, "email"),
    password: formString(formData, "password"),
  });
  const values = formValues(formData);

  if (!parsed.success) {
    return { fieldErrors: firstFieldErrors(parsed.error), values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    if (isServiceFailure(error)) {
      console.error("login: auth service failure", error.code, error.status);
      return { error: SERVICE_ERROR, values };
    }
    return {
      error: isRateLimit(error) ? RATE_LIMIT_ERROR : LOGIN_ERROR,
      values,
    };
  }

  // `next` só vale se for a tela de consentimento; qualquer outro valor cai no destino padrão.
  redirect(safeNextPath(formString(formData, "next")) ?? "/");
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  // "local" drops this browser's session cookies before any network call, so the
  // user is signed out here even if Supabase is unreachable. (The default scope
  // is "global", which keeps the cookies when revocation fails and signs out
  // every other device too.)
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
