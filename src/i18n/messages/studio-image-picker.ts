import { defineMessages } from "../define.ts";

export const imagePickerMessages = defineMessages(
  {
    emptyLabel: "Arraste imagens aqui ou clique para escolher",
    addLabel: "Adicionar imagem",
    alt: "Imagem",
    unsupportedType: "Use imagens PNG, JPEG ou WebP.",
    readError: "Não foi possível ler essa imagem.",
    removeImage: "Remover imagem",
    sentOnSave: "As imagens são enviadas ao servidor quando você salva.",
  },
  {
    "en-US": {
      emptyLabel: "Drag images here or click to choose",
      addLabel: "Add image",
      alt: "Image",
      unsupportedType: "Use PNG, JPEG or WebP images.",
      readError: "Couldn't read this image.",
      removeImage: "Remove image",
      sentOnSave: "Images are uploaded to the server when you save.",
    },
    "es-ES": {
      emptyLabel: "Arrastra imágenes aquí o haz clic para elegir",
      addLabel: "Añadir imagen",
      alt: "Imagen",
      unsupportedType: "Usa imágenes PNG, JPEG o WebP.",
      readError: "No se pudo leer esta imagen.",
      removeImage: "Quitar imagen",
      sentOnSave: "Las imágenes se envían al servidor cuando guardas.",
    },
  },
);
