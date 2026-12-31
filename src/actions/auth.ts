"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ZodError } from "zod";

import { authActionMessages } from "@/i18n/messages/app-auth-actions";
import { getLocale, getMessages } from "@/i18n/server";
import { buildEmailRedirectTo } from "@/lib/auth-confirm";
import { postLoginPath } from "@/lib/auth-routes";
import { allowAuthAttempt } from "@/lib/rate-limit-auth";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import {
  createLoginSchema,
  createPasswordSchema,
  createProfileSchema,
  createSignupSchema,
} from "@/lib/validation";
import type { AuthFormState, ProfileFormState } from "@/lib/validation";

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

/** `emailSent` = conta criada e aguardando confirmação do e-mail (confirmação ligada no Supabase). */
export type SignupState = AuthFormState & { emailSent?: true };

export async function signup(
  _prevState: SignupState,
  formData: FormData
): Promise<SignupState> {
  const t = await getMessages(authActionMessages);
  const locale = await getLocale();
  const parsed = createSignupSchema(locale).safeParse({
    name: formString(formData, "name"),
    email: formString(formData, "email"),
    password: formString(formData, "password"),
  });
  const values = formValues(formData);
  // `next` comes from a form field, so it is validated again here (postLoginPath).
  const next = formString(formData, "next");

  if (!parsed.success) {
    return { fieldErrors: firstFieldErrors(parsed.error), values };
  }

  const { name, email, password } = parsed.data;
  // Origem do e-mail de confirmação: SITE_URL (fora de produção, localhost também). Nunca vem
  // de X-Forwarded-*. Sem origem confiável, fica sem emailRedirectTo e o Supabase usa a Site URL.
  const requestHeaders = await headers();
  const emailRedirectTo = buildEmailRedirectTo({
    siteUrl: process.env.SITE_URL,
    isProduction: process.env.NODE_ENV === "production",
    host: requestHeaders.get("host"),
  });

  if (!allowAuthAttempt("signup", requestHeaders, email)) {
    return { error: t.rateLimit, values };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name }, ...(emailRedirectTo ? { emailRedirectTo } : {}) },
  });

  if (error) {
    if (error.code === "weak_password") {
      return { fieldErrors: { password: t.passwordWeak }, values };
    }
    if (isServiceFailure(error)) {
      // Log only code/status: never the e-mail, password or error message.
      console.error("signup: auth service failure", error.code, error.status);
      return { error: t.serviceError, values };
    }
    return {
      error: isRateLimit(error) ? t.rateLimit : t.signupError,
      values,
    };
  }

  // Sem sessão: a confirmação de e-mail está ligada. Não é erro; a tela pede para verificar o e-mail.
  if (!data.session) {
    return { emailSent: true };
  }

  redirect(postLoginPath(next));
}

export async function login(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const t = await getMessages(authActionMessages);
  const locale = await getLocale();
  const parsed = createLoginSchema(locale).safeParse({
    email: formString(formData, "email"),
    password: formString(formData, "password"),
  });
  const values = formValues(formData);
  // `next` comes from a form field, so it is validated again here (postLoginPath).
  const next = formString(formData, "next");

  if (!parsed.success) {
    return { fieldErrors: firstFieldErrors(parsed.error), values };
  }

  if (!allowAuthAttempt("login", await headers(), parsed.data.email)) {
    return { error: t.rateLimit, values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    if (error.code === "email_not_confirmed") {
      return { error: t.emailNotConfirmed, values };
    }
    if (isServiceFailure(error)) {
      console.error("login: auth service failure", error.code, error.status);
      return { error: t.serviceError, values };
    }
    return {
      error: isRateLimit(error) ? t.rateLimit : t.loginError,
      values,
    };
  }

  // `next` pode ser a tela de consentimento OAuth ou um caminho de projeto válido;
  // qualquer outro valor cai no destino padrão (postLoginPath).
  redirect(safeNextPath(next) ?? postLoginPath(next));
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  // "local" drops this browser's session cookies before any network call, so the
  // user is signed out here even if Supabase is unreachable. (The default scope
  // is "global", which keeps the cookies when revocation fails and signs out
  // every other device too.)
  await supabase.auth.signOut({ scope: "local" });
  redirect("/app/login");
}

export async function updateProfile(
  _prevState: ProfileFormState,
  formData: FormData
): Promise<ProfileFormState> {
  const t = await getMessages(authActionMessages);
  const locale = await getLocale();
  const parsed = createProfileSchema(locale).safeParse({
    name: formString(formData, "name"),
    email: formString(formData, "email"),
    currentPassword: formString(formData, "currentPassword"),
    newPassword: formString(formData, "newPassword"),
  });
  if (!parsed.success) {
    const fieldErrors: NonNullable<ProfileFormState["fieldErrors"]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (field === "name" || field === "email") {
        fieldErrors[field] ??= issue.message;
      }
    }
    return { fieldErrors };
  }

  const { name, email, currentPassword, newPassword } = parsed.data;
  if (newPassword) {
    const pw = createPasswordSchema(locale).safeParse(newPassword);
    if (!pw.success) {
      return { fieldErrors: { newPassword: pw.error.issues[0].message } };
    }
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return { error: t.notSignedIn };

  const emailChanged = email !== (user.email ?? "").toLowerCase();
  const passwordChanged = newPassword.length > 0;

  if (emailChanged || passwordChanged) {
    if (!currentPassword) {
      return { fieldErrors: { currentPassword: t.profileCurrentPasswordRequired } };
    }
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email ?? "",
      password: currentPassword,
    });
    if (verifyError) {
      if (isServiceFailure(verifyError)) return { error: t.serviceError };
      return {
        fieldErrors: {
          currentPassword: isRateLimit(verifyError)
            ? t.rateLimit
            : t.profileCurrentPasswordWrong,
        },
      };
    }
  }

  const { error: nameError } = await supabase
    .from("users")
    .update({ name })
    .eq("id", user.id);
  if (nameError) {
    console.error("updateProfile: name update failed", nameError.code);
    return { error: t.profileError };
  }

  const attrs: {
    data: { name: string };
    email?: string;
    password?: string;
    current_password?: string;
  } = { data: { name } };
  if (emailChanged) attrs.email = email;
  if (passwordChanged) {
    attrs.password = newPassword;
    // Exigido pelo Supabase com "require current password" ligado.
    attrs.current_password = currentPassword;
  }

  const { error: updateError } = await supabase.auth.updateUser(attrs);
  if (updateError) {
    if (updateError.code === "weak_password") {
      return { fieldErrors: { newPassword: t.passwordWeak } };
    }
    if (updateError.code === "same_password") {
      return { fieldErrors: { newPassword: t.passwordSameAsCurrent } };
    }
    if (updateError.code === "email_exists") {
      return { fieldErrors: { email: t.emailInUse } };
    }
    console.error("updateProfile: auth update failed", updateError.code, updateError.status);
    return {
      error: isServiceFailure(updateError)
        ? t.serviceError
        : isRateLimit(updateError)
          ? t.rateLimit
          : t.profileError,
    };
  }

  revalidatePath("/app", "layout");
  return {
    success: emailChanged ? t.profileUpdatedConfirmEmail : t.profileUpdated,
  };
}
