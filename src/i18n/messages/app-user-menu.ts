import { defineMessages } from "../define.ts";

const ptBR = {
  editProfile: "Editar perfil",
  signOut: "Sair",
  subscription: "Assinatura",
  signOutConfirmTitle: "Sair da conta?",
  signOutConfirmBody: "Você precisa fazer login de novo para continuar usando o app.",
  cancel: "Cancelar",
};

export const userMenuMessages = defineMessages(ptBR, {
  "en-US": {
    editProfile: "Edit profile",
    signOut: "Sign out",
    subscription: "Subscription",
    signOutConfirmTitle: "Sign out?",
    signOutConfirmBody: "You'll need to log in again to keep using the app.",
    cancel: "Cancel",
  },
  "es-ES": {
    editProfile: "Editar perfil",
    signOut: "Cerrar sesión",
    subscription: "Suscripción",
    signOutConfirmTitle: "¿Cerrar sesión?",
    signOutConfirmBody: "Tendrás que iniciar sesión de nuevo para seguir usando la app.",
    cancel: "Cancelar",
  },
});
