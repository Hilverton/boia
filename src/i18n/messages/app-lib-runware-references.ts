import { defineMessages } from "../define.ts";

const ptBR = {
  noReferenceImages: "Este modelo não aceita imagens de referência.",
  tooManyAttached: "Muitas imagens anexadas para este modelo.",
  attachedOutOfLimits: "Imagem anexada fora dos limites do modelo.",
  generationFailed: "Falha na geração.",
  elementsFailed: "Não foi possível usar os elementos citados.",
  elementMissing: (handle: string) => `@${handle} (não encontrado)`,
  elementNoImages: (handle: string) => `@${handle} (sem imagens)`,
  elementDropped: (handle: string, max: number) =>
    `@${handle} (acima do limite de ${max} imagens do modelo)`,
  noAudio: "Este modelo não aceita áudio de referência.",
  onlyOneAudio: "Este modelo aceita apenas um áudio de referência.",
  tooManyAudio: "Muitos áudios de referência para este modelo.",
  videoNotFound: "Vídeo de referência não encontrado.",
  videoUnavailable: "Vídeo de referência indisponível.",
};

export const runwareReferencesMessages = defineMessages(ptBR, {
  "en-US": {
    noReferenceImages: "This model does not accept reference images.",
    tooManyAttached: "Too many images attached for this model.",
    attachedOutOfLimits: "An attached image is outside the model's limits.",
    generationFailed: "Generation failed.",
    elementsFailed: "Could not use the elements you mentioned.",
    elementMissing: (handle: string) => `@${handle} (not found)`,
    elementNoImages: (handle: string) => `@${handle} (no images)`,
    elementDropped: (handle: string, max: number) =>
      `@${handle} (over the limit of ${max} images for this model)`,
    noAudio: "This model does not accept reference audio.",
    onlyOneAudio: "This model accepts only one reference audio.",
    tooManyAudio: "Too many reference audio files for this model.",
    videoNotFound: "Reference video not found.",
    videoUnavailable: "Reference video unavailable.",
  },
  "es-ES": {
    noReferenceImages: "Este modelo no admite imágenes de referencia.",
    tooManyAttached: "Hay demasiadas imágenes adjuntas para este modelo.",
    attachedOutOfLimits: "Una imagen adjunta supera los límites del modelo.",
    generationFailed: "La generación falló.",
    elementsFailed: "No se pudieron usar los elementos mencionados.",
    elementMissing: (handle: string) => `@${handle} (no encontrado)`,
    elementNoImages: (handle: string) => `@${handle} (sin imágenes)`,
    elementDropped: (handle: string, max: number) =>
      `@${handle} (por encima del límite de ${max} imágenes del modelo)`,
    noAudio: "Este modelo no admite audio de referencia.",
    onlyOneAudio: "Este modelo admite solo un audio de referencia.",
    tooManyAudio: "Hay demasiados audios de referencia para este modelo.",
    videoNotFound: "No se encontró el vídeo de referencia.",
    videoUnavailable: "El vídeo de referencia no está disponible.",
  },
});
