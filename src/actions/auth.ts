"use server";

import { redirect } from "next/navigation";
import type { ZodError } from "zod";

import { createClient } from "@/lib/supabase/server";
import { loginSchema, signupSchema } from "@/lib/validation";
import type { AuthFormState } from "@/lib/validation";

const LOGIN_ERROR = "E-mail ou senha incorretos.";
const SIGNUP_ERROR =
  "Não foi possível criar a conta. Verifique os dados e tente novamente.";
const RATE_LIMIT_ERROR =
  "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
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
    return {
      error: isRateLimit(error) ? RATE_LIMIT_ERROR : LOGIN_ERROR,
      values,
    };
  }

  redirect("/");
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
