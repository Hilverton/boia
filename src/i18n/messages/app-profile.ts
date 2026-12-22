import { defineMessages } from "../define.ts";

const ptBR = {
  title: "Editar perfil",
  close: "Fechar",
  name: "Nome",
  email: "E-mail",
  newPassword: "Nova senha",
  newPasswordPlaceholder: "Deixe em branco para manter",
  currentPassword: "Senha atual",
  currentPasswordPlaceholder: "Necessária para trocar e-mail ou senha",
  saving: "Salvando...",
  save: "Salvar",
};

export const profileMessages = defineMessages(ptBR, {
  "en-US": {
    title: "Edit profile",
    close: "Close",
    name: "Name",
    email: "Email",
    newPassword: "New password",
    newPasswordPlaceholder: "Leave blank to keep",
    currentPassword: "Current password",
    currentPasswordPlaceholder: "Required to change email or password",
    saving: "Saving...",
    save: "Save",
  },
  "es-ES": {
    title: "Editar perfil",
    close: "Cerrar",
    name: "Nombre",
    email: "Correo electrónico",
    newPassword: "Nueva contraseña",
    newPasswordPlaceholder: "Déjala en blanco para mantenerla",
    currentPassword: "Contraseña actual",
    currentPasswordPlaceholder: "Necesaria para cambiar el correo o la contraseña",
    saving: "Guardando...",
    save: "Guardar",
  },
});
