import { defineMessages } from "../define.ts";

const ptBR = {
  firstFrame: "Primeiro quadro",
  lastFrame: "Último quadro",
  attachment: (n: number) => `Anexo ${n}`,
  audio: (n: number) => `Áudio ${n}`,
  video: (n: number) => `Vídeo ${n}`,
};

export const referenceLabelMessages = defineMessages(ptBR, {
  "en-US": {
    firstFrame: "First frame",
    lastFrame: "Last frame",
    attachment: (n: number) => `Attachment ${n}`,
    audio: (n: number) => `Audio ${n}`,
    video: (n: number) => `Video ${n}`,
  },
  "es-ES": {
    firstFrame: "Primer fotograma",
    lastFrame: "Último fotograma",
    attachment: (n: number) => `Adjunto ${n}`,
    audio: (n: number) => `Audio ${n}`,
    video: (n: number) => `Vídeo ${n}`,
  },
});
