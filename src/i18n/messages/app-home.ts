import { defineMessages } from "../define.ts";

const ptBR = {
  heroSunset: "Paisagem ao pôr do sol",
  heroNeonCity: "Cidade neon à noite",
  heroAurora: "Aurora sobre montanhas",
  headline: "Dê vida às suas histórias",
  myProjects: "Meus projetos",
  projectCount: (count: number) => (count === 1 ? "1 projeto" : `${count} projetos`),
};

export const homeMessages = defineMessages(ptBR, {
  "en-US": {
    heroSunset: "Sunset landscape",
    heroNeonCity: "Neon city at night",
    heroAurora: "Aurora over mountains",
    headline: "Bring your stories to life",
    myProjects: "My projects",
    projectCount: (count: number) => (count === 1 ? "1 project" : `${count} projects`),
  },
  "es-ES": {
    heroSunset: "Paisaje al atardecer",
    heroNeonCity: "Ciudad de neón por la noche",
    heroAurora: "Aurora sobre las montañas",
    headline: "Da vida a tus historias",
    myProjects: "Mis proyectos",
    projectCount: (count: number) => (count === 1 ? "1 proyecto" : `${count} proyectos`),
  },
});
