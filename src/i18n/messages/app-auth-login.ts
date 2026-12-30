import { defineMessages } from "../define.ts";

const ptBR = {
  title: "Entrar",
  subtitle: "Acesse seu estúdio.",
  emailLabel: "E-mail",
  emailPlaceholder: "voce@exemplo.com",
  passwordLabel: "Senha",
  showPassword: "Mostrar senha",
  hidePassword: "Ocultar senha",
  submit: "Entrar",
  submitting: "Entrando…",
  noAccount: "Não tem conta?",
  createAccount: "Criar conta",
  confirmFailed: "Não foi possível confirmar seu e-mail. O link pode ter expirado: entre ou crie a conta de novo.",
};

export const authLoginMessages = defineMessages(ptBR, {
  "en-US": {
    title: "Sign in",
    subtitle: "Access your studio.",
    emailLabel: "Email",
    emailPlaceholder: "you@example.com",
    passwordLabel: "Password",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submit: "Sign in",
    submitting: "Signing in…",
    noAccount: "Don't have an account?",
    createAccount: "Create account",
    confirmFailed: "We couldn't confirm your email. The link may have expired: sign in or create the account again.",
  },
  "es-ES": {
    title: "Iniciar sesión",
    subtitle: "Accede a tu estudio.",
    emailLabel: "Correo electrónico",
    emailPlaceholder: "tu@ejemplo.com",
    passwordLabel: "Contraseña",
    showPassword: "Mostrar contraseña",
    hidePassword: "Ocultar contraseña",
    submit: "Iniciar sesión",
    submitting: "Iniciando sesión…",
    noAccount: "¿No tienes cuenta?",
    createAccount: "Crear cuenta",
    confirmFailed: "No pudimos confirmar tu correo. El enlace puede haber caducado: inicia sesión o crea la cuenta de nuevo.",
  },
});
