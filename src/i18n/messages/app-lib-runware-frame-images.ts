import { defineMessages } from "../define.ts";

const ptBR = {
  firstFrameRequired: "Escolha pelo menos o primeiro quadro.",
  modelNeedsFrames: (min: number) => `Este modelo precisa de ${min} quadros.`,
  onlyFirstFrame: "Este modelo aceita só o primeiro quadro.",
  maxFrames: (limit: number) => `Máximo de ${limit} quadros para este modelo.`,
};

export const runwareFrameImagesMessages = defineMessages(ptBR, {
  "en-US": {
    firstFrameRequired: "Choose at least the first frame.",
    modelNeedsFrames: (min: number) => `This model needs ${min} frames.`,
    onlyFirstFrame: "This model only accepts the first frame.",
    maxFrames: (limit: number) => `Maximum of ${limit} frames for this model.`,
  },
  "es-ES": {
    firstFrameRequired: "Elige al menos el primer fotograma.",
    modelNeedsFrames: (min: number) => `Este modelo necesita ${min} fotogramas.`,
    onlyFirstFrame: "Este modelo solo admite el primer fotograma.",
    maxFrames: (limit: number) => `Máximo de ${limit} fotogramas para este modelo.`,
  },
});
