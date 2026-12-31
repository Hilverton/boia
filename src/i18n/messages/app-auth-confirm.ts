import { defineMessages } from "../define.ts";

const ptBR = {
  title: "Confirmar e-mail",
  text: "Continue só se foi você quem criou a conta ou pediu a troca de e-mail. Você vai entrar na conta que gerou este link.",
  signedIn: (email: string) =>
    `Você está conectado como ${email}. Se o link for de outra conta, essa sessão será substituída.`,
  replace: "Quero continuar e permitir a troca de conta.",
  confirm: "Confirmar e entrar",
  cancel: "Cancelar",
};

export const authConfirmMessages = defineMessages(ptBR, {
  "en-US": {
    title: "Confirm your email",
    text: "Continue only if you created the account or asked to change the email. You will be signed in to the account that generated this link.",
    signedIn: (email: string) =>
      `You are signed in as ${email}. If the link belongs to another account, this session will be replaced.`,
    replace: "I want to continue and allow the account to change.",
    confirm: "Confirm and sign in",
    cancel: "Cancel",
  },
  "es-ES": {
    title: "Confirmar correo",
    text: "Continúa solo si tú creaste la cuenta o pediste el cambio de correo. Iniciarás sesión en la cuenta que generó este enlace.",
    signedIn: (email: string) =>
      `Has iniciado sesión como ${email}. Si el enlace es de otra cuenta, esta sesión se sustituirá.`,
    replace: "Quiero continuar y permitir el cambio de cuenta.",
    confirm: "Confirmar y entrar",
    cancel: "Cancelar",
  },
});
