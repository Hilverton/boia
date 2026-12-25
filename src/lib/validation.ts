import * as z from "zod";

import { DEFAULT_LOCALE, type Locale } from "../i18n/config.ts";
import { validationMessages } from "../i18n/messages/app-validation.ts";

export type AuthFieldName = "name" | "email" | "password";

export type AuthFormState = {
  error?: string;
  fieldErrors?: Partial<Record<AuthFieldName, string>>;
  values?: { name?: string; email?: string };
};

// bcrypt (used by Supabase Auth) limits passwords to 72 BYTES, not characters.
const utf8Length = (value: string) => new TextEncoder().encode(value).length;

/** Locale-aware factories. The exported `*Schema` constants below are the pt-BR defaults. */

export function createPasswordSchema(locale: Locale = DEFAULT_LOCALE) {
  const t = validationMessages[locale];
  return z
    .string()
    .min(8, t.passwordWeak)
    .refine((value) => utf8Length(value) <= 72, t.passwordLong)
    .regex(/[a-zA-Z]/, t.passwordWeak)
    .regex(/[0-9]/, t.passwordWeak)
    .regex(/[^a-zA-Z0-9]/, t.passwordWeak);
}

export function createSignupSchema(locale: Locale = DEFAULT_LOCALE) {
  const t = validationMessages[locale];
  return z.object({
    name: z.string().trim().min(2, t.nameError).max(80, t.nameError),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email(t.emailError)
      .max(254, t.emailError),
    password: createPasswordSchema(locale),
  });
}

export function createLoginSchema(locale: Locale = DEFAULT_LOCALE) {
  const t = validationMessages[locale];
  return z.object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email(t.emailError)
      .max(254, t.emailError),
    password: z.string().min(1, t.loginPasswordEmpty),
  });
}

export function createProfileSchema(locale: Locale = DEFAULT_LOCALE) {
  const signup = createSignupSchema(locale);
  return z.object({
    name: signup.shape.name,
    email: signup.shape.email,
    currentPassword: z.string(),
    newPassword: z.string(),
  });
}

export type ProfileFieldName = "name" | "email" | "currentPassword" | "newPassword";

export type ProfileFormState = {
  error?: string;
  success?: string;
  fieldErrors?: Partial<Record<ProfileFieldName, string>>;
};

export const signupSchema = createSignupSchema();

export const loginSchema = createLoginSchema();

export const profileSchema = createProfileSchema();

export const newPasswordSchema = createPasswordSchema();
