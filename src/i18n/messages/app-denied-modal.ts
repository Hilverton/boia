import { defineMessages } from "../define.ts";

const ptBR = {
  title: "Gerações negadas & ocultas",
  subtitle: "Área de privacidade restrita",
  intro: "Digite sua senha de acesso para visualizar itens ocultos ou bloqueados por segurança.",
  passwordPlaceholder: "Senha de acesso",
  passwordTooShort: "Digite ao menos 4 caracteres.",
  cancel: "Cancelar",
  unlock: "Desbloquear",
  failedCount: (count: number) =>
    count === 1
      ? "1 geração falhou ou foi cancelada."
      : `${count} gerações falharam ou foram canceladas.`,
  failedFallback: "A geração falhou.",
  typeVideo: "Vídeo",
  typeImage: "Imagem",
  close: "Fechar",
  emptyTitle: "Nenhum item oculto no momento",
  emptyBody: "Todas as suas gerações estão visíveis normalmente na galeria e projetos.",
};

export const deniedModalMessages = defineMessages(ptBR, {
  "en-US": {
    title: "Denied & hidden generations",
    subtitle: "Restricted privacy area",
    intro: "Enter your access password to view hidden or security-blocked items.",
    passwordPlaceholder: "Access password",
    passwordTooShort: "Enter at least 4 characters.",
    cancel: "Cancel",
    unlock: "Unlock",
    failedCount: (count: number) =>
      count === 1
        ? "1 generation failed or was cancelled."
        : `${count} generations failed or were cancelled.`,
    failedFallback: "The generation failed.",
    typeVideo: "Video",
    typeImage: "Image",
    close: "Close",
    emptyTitle: "No hidden items right now",
    emptyBody: "All your generations are visible normally in the gallery and projects.",
  },
  "es-ES": {
    title: "Generaciones denegadas y ocultas",
    subtitle: "Área de privacidad restringida",
    intro: "Introduce tu contraseña de acceso para ver los elementos ocultos o bloqueados por seguridad.",
    passwordPlaceholder: "Contraseña de acceso",
    passwordTooShort: "Escribe al menos 4 caracteres.",
    cancel: "Cancelar",
    unlock: "Desbloquear",
    failedCount: (count: number) =>
      count === 1
        ? "1 generación falló o fue cancelada."
        : `${count} generaciones fallaron o fueron canceladas.`,
    failedFallback: "La generación falló.",
    typeVideo: "Vídeo",
    typeImage: "Imagen",
    close: "Cerrar",
    emptyTitle: "No hay elementos ocultos por ahora",
    emptyBody: "Todas tus generaciones se ven con normalidad en la galería y en los proyectos.",
  },
});
