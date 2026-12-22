import { defineMessages } from "../define.ts";

const ptBR = {
  audioType: "Use um áudio MP3 (.mp3) como referência.",
  audioSize: "O áudio passa do limite de 4 MB.",
  videoType: "Use um vídeo MP4 (.mp4) ou WebM (.webm) como referência.",
  videoSize: "O vídeo passa do limite de 25 MB.",
};

export const referenceFilesMessages = defineMessages(ptBR, {
  "en-US": {
    audioType: "Use an MP3 audio file (.mp3) as a reference.",
    audioSize: "The audio is over the 4 MB limit.",
    videoType: "Use an MP4 (.mp4) or WebM (.webm) video as a reference.",
    videoSize: "The video is over the 25 MB limit.",
  },
  "es-ES": {
    audioType: "Usa un audio MP3 (.mp3) como referencia.",
    audioSize: "El audio supera el límite de 4 MB.",
    videoType: "Usa un vídeo MP4 (.mp4) o WebM (.webm) como referencia.",
    videoSize: "El vídeo supera el límite de 25 MB.",
  },
});
