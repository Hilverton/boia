import { defineMessages } from "../define.ts";

const ptBR = {
  operations: {
    fileSize: "tamanho do arquivo",
    width: "largura",
    height: "altura",
    area: "área",
    ratio: "proporção",
  },
  belowMinimum: (position: number, what: string, actual: string, limit: string) =>
    `Imagem ${position}: ${what} ${actual} abaixo do mínimo de ${limit}.`,
  aboveMaximum: (position: number, what: string, actual: string, limit: string) =>
    `Imagem ${position}: ${what} ${actual} acima do máximo de ${limit}.`,
};

export const runwareConstraintsMessages = defineMessages(ptBR, {
  "en-US": {
    operations: {
      fileSize: "file size",
      width: "width",
      height: "height",
      area: "area",
      ratio: "aspect ratio",
    },
    belowMinimum: (position: number, what: string, actual: string, limit: string) =>
      `Image ${position}: ${what} ${actual} is below the minimum of ${limit}.`,
    aboveMaximum: (position: number, what: string, actual: string, limit: string) =>
      `Image ${position}: ${what} ${actual} is above the maximum of ${limit}.`,
  },
  "es-ES": {
    operations: {
      fileSize: "tamaño del archivo",
      width: "anchura",
      height: "altura",
      area: "área",
      ratio: "proporción",
    },
    belowMinimum: (position: number, what: string, actual: string, limit: string) =>
      `Imagen ${position}: ${what} ${actual} por debajo del mínimo de ${limit}.`,
    aboveMaximum: (position: number, what: string, actual: string, limit: string) =>
      `Imagen ${position}: ${what} ${actual} por encima del máximo de ${limit}.`,
  },
});
