import { defineMessages } from "../define.ts";

const ptBR = {
  unsupportedType: "Só é possível recriar gerações de imagem ou vídeo.",
  notReady: "Só é possível recriar gerações prontas.",
  insufficient: "Esta geração não pode ser recriada.",
  lookupFailed: "Não foi possível verificar os anexos da geração.",
  readFailed: "Não foi possível ler os anexos da geração.",
  copyFailed: "Não foi possível copiar as referências de mídia.",
};

export const recreateRequestMessages = defineMessages(ptBR, {
  "en-US": {
    unsupportedType: "Only image or video generations can be recreated.",
    notReady: "Only finished generations can be recreated.",
    insufficient: "This generation cannot be recreated.",
    lookupFailed: "Could not check the generation's attachments.",
    readFailed: "Could not read the generation's attachments.",
    copyFailed: "Could not copy the media references.",
  },
  "es-ES": {
    unsupportedType: "Solo se pueden recrear generaciones de imagen o vídeo.",
    notReady: "Solo se pueden recrear generaciones completadas.",
    insufficient: "Esta generación no se puede recrear.",
    lookupFailed: "No se pudieron comprobar los adjuntos de la generación.",
    readFailed: "No se pudieron leer los adjuntos de la generación.",
    copyFailed: "No se pudieron copiar las referencias de medios.",
  },
});
