import { defineMessages } from "../define.ts";

const ptBR = {
  cancelled: "Geração cancelada.",
  /** Display text for the failure messages the generation routes store in params.error. */
  failures: {
    generationFailed: "Falha na geração.",
    invalidImageUrl: "URL de imagem inválida.",
    invalidVideoUrl: "URL de vídeo inválida.",
    expired: "A geração expirou.",
  },
};

export const generationsMessages = defineMessages(ptBR, {
  "en-US": {
    cancelled: "Generation cancelled.",
    failures: {
      generationFailed: "Generation failed.",
      invalidImageUrl: "Invalid image URL.",
      invalidVideoUrl: "Invalid video URL.",
      expired: "The generation expired.",
    },
  },
  "es-ES": {
    cancelled: "Generación cancelada.",
    failures: {
      generationFailed: "La generación falló.",
      invalidImageUrl: "URL de imagen no válida.",
      invalidVideoUrl: "URL de vídeo no válida.",
      expired: "La generación caducó.",
    },
  },
});
