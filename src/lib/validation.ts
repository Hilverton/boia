import * as z from "zod";

export type AuthFieldName = "name" | "email" | "password";

export type AuthFormState = {
  error?: string;
  fieldErrors?: Partial<Record<AuthFieldName, string>>;
  values?: { name?: string; email?: string };
};

const NAME_ERROR = "Informe seu nome (mínimo 2 caracteres).";
const EMAIL_ERROR = "Informe um e-mail válido.";
const SIGNUP_PASSWORD_WEAK =
  "A senha deve ter no mínimo 8 caracteres, com letra, número e caractere especial.";
const SIGNUP_PASSWORD_LONG =
  "A senha pode ter no máximo 72 bytes (letras acentuadas e emojis contam mais).";

// bcrypt (used by Supabase Auth) limits passwords to 72 BYTES, not characters.
const utf8Length = (value: string) => new TextEncoder().encode(value).length;
const LOGIN_PASSWORD_EMPTY = "Informe sua senha.";

export const signupSchema = z.object({
  name: z.string().trim().min(2, NAME_ERROR).max(80, NAME_ERROR),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email(EMAIL_ERROR)
    .max(254, EMAIL_ERROR),
  password: z
    .string()
    .min(8, SIGNUP_PASSWORD_WEAK)
    .refine((value) => utf8Length(value) <= 72, SIGNUP_PASSWORD_LONG)
    .regex(/[a-zA-Z]/, SIGNUP_PASSWORD_WEAK)
    .regex(/[0-9]/, SIGNUP_PASSWORD_WEAK)
    .regex(/[^a-zA-Z0-9]/, SIGNUP_PASSWORD_WEAK),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email(EMAIL_ERROR)
    .max(254, EMAIL_ERROR),
  password: z.string().min(1, LOGIN_PASSWORD_EMPTY),
});

export type ProfileFieldName = "name" | "email" | "currentPassword" | "newPassword";

export type ProfileFormState = {
  error?: string;
  success?: string;
  fieldErrors?: Partial<Record<ProfileFieldName, string>>;
};

export const profileSchema = z.object({
  name: signupSchema.shape.name,
  email: signupSchema.shape.email,
  currentPassword: z.string(),
  newPassword: z.string(),
});

export const newPasswordSchema = signupSchema.shape.password;
