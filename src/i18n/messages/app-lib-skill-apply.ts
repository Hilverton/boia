import { defineMessages } from "../define.ts";

const ptBR = {
  imageCount: (count: number) => (count === 1 ? "1 imagem" : `${count} imagens`),
  overflow: (limit: string, excess: number) =>
    `Este modelo aceita até ${limit}: remova ${excess} para gerar.`,
};

export const skillApplyMessages = defineMessages(ptBR, {
  "en-US": {
    imageCount: (count: number) => (count === 1 ? "1 image" : `${count} images`),
    overflow: (limit: string, excess: number) =>
      `This model accepts up to ${limit}: remove ${excess} to generate.`,
  },
  "es-ES": {
    imageCount: (count: number) => (count === 1 ? "1 imagen" : `${count} imágenes`),
    overflow: (limit: string, excess: number) =>
      `Este modelo acepta hasta ${limit}: quita ${excess} para generar.`,
  },
});
