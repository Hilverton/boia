"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ZodError } from "zod";

import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import {
  loginSchema,
  newPasswordSchema,
  profileSchema,
  signupSchema,
} from "@/lib/validation";
import type { AuthFormState, ProfileFormState } from "@/lib/validation";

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

const PROFILE_CURRENT_PASSWORD_REQUIRED =
  "Informe a senha atual para alterar e-mail ou senha.";
const PROFILE_CURRENT_PASSWORD_WRONG = "Senha atual incorreta.";
const PROFILE_ERROR = "Não foi possível atualizar o perfil. Tente novamente.";
const NOT_SIGNED_IN = "Sessão expirada. Entre novamente.";

export async function updateProfile(
  _prevState: ProfileFormState,
  formData: FormData
): Promise<ProfileFormState> {
  const parsed = profileSchema.safeParse({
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
    const pw = newPasswordSchema.safeParse(newPassword);
    if (!pw.success) {
      return { fieldErrors: { newPassword: pw.error.issues[0].message } };
    }
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return { error: NOT_SIGNED_IN };

  const emailChanged = email !== (user.email ?? "").toLowerCase();
  const passwordChanged = newPassword.length > 0;

  if (emailChanged || passwordChanged) {
    if (!currentPassword) {
      return { fieldErrors: { currentPassword: PROFILE_CURRENT_PASSWORD_REQUIRED } };
    }
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email ?? "",
      password: currentPassword,
    });
    if (verifyError) {
      if (isServiceFailure(verifyError)) return { error: SERVICE_ERROR };
      return {
        fieldErrors: {
          currentPassword: isRateLimit(verifyError)
            ? RATE_LIMIT_ERROR
            : PROFILE_CURRENT_PASSWORD_WRONG,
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
    return { error: PROFILE_ERROR };
  }

  const attrs: { data: { name: string }; email?: string; password?: string } = {
    data: { name },
  };
  if (emailChanged) attrs.email = email;
  if (passwordChanged) attrs.password = newPassword;

  const { error: updateError } = await supabase.auth.updateUser(attrs);
  if (updateError) {
    if (updateError.code === "weak_password") {
      return { fieldErrors: { newPassword: SIGNUP_PASSWORD_WEAK } };
    }
    if (updateError.code === "same_password") {
      return { fieldErrors: { newPassword: "A nova senha deve ser diferente da atual." } };
    }
    if (updateError.code === "email_exists") {
      return { fieldErrors: { email: "Este e-mail já está em uso." } };
    }
    console.error("updateProfile: auth update failed", updateError.code, updateError.status);
    return {
      error: isServiceFailure(updateError)
        ? SERVICE_ERROR
        : isRateLimit(updateError)
          ? RATE_LIMIT_ERROR
          : PROFILE_ERROR,
    };
  }

  revalidatePath("/", "layout");
  return {
    success: emailChanged
      ? "Perfil atualizado. Confirme a mudança de e-mail pelo link enviado ao novo endereço."
      : "Perfil atualizado.",
  };
}
