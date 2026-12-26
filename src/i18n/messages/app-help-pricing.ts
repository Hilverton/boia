import { defineMessages } from "../define.ts";

const ptBR = {
  heroBadge: "Preço real de fábrica",
  heroTitle: "Gere mais, gaste menos.",
  heroText:
    "Estúdio de imagem e vídeo com IA sem pacotes de créditos. Você conecta sua conta Runware e paga o preço real de cada geração, direto a ela.",
  startTitle: "Comece em 4 passos",
  steps: [
    {
      title: "Assine um plano",
      text: "Escolha o Essencial ou o Completo, em Assinatura. Os valores estão logo abaixo.",
    },
    {
      title: "Crie sua conta na Runware",
      text: "Cadastre-se em runware.ai e gere uma chave de API.",
    },
    {
      title: "Coloque créditos na Runware",
      text: "O saldo fica na sua conta Runware. O Palette Studio não vende créditos: você paga a assinatura mensal do estúdio, e a geração é cobrada direto na sua conta Runware.",
    },
    {
      title: "Conecte a chave",
      text: "Cole a chave no Palette Studio. Ela é validada na hora e o saldo aparece na mesma janela.",
    },
  ],
  plansTitle: "Planos de assinatura",
  plansText: "A assinatura dá acesso ao estúdio. Cada geração é cobrada à parte, na sua conta Runware.",
  plansAction: "Ver assinatura",
  providersTitle: "Provedores",
  available: "Disponível",
  runwareText: "Modelos de imagem e vídeo, cobrados direto na sua conta.",
  openRunware: "Abrir runware.ai",
  comingSoon: "Em breve: WaveSpeed",
  comingSoonText: "Ainda não disponível.",
  featuresTitle: "O que dá para fazer no estúdio",
  features: [
    {
      id: "uploads",
      title: "Uploads",
      text: "Anexe imagens, vídeos ou áudio MP3 como referência, ou cole imagens com Ctrl+V. O que é aceito varia por modelo.",
    },
    {
      id: "elements",
      title: "Elementos",
      text: "Cadastre personagens, locais e objetos e cite-os no prompt com @ para manter a consistência.",
    },
    {
      id: "skills",
      title: "Skills",
      text: "Receitas prontas que aplicam prompt, modo e materiais de uma vez.",
    },
    {
      id: "favorites",
      title: "Favoritos",
      text: "Marque a estrela de uma geração para encontrá-la depois em Meus Favoritos.",
    },
  ],
  faqTitle: "Perguntas frequentes",
  faq: [
    {
      question: "Quanto custa usar o Palette Studio?",
      answer:
        "A assinatura mensal do Palette Studio, no plano Essencial ou Completo, mais o preço de cada geração, pago à Runware direto da sua conta, sem margem por cima.",
    },
    {
      question: "Onde minha chave fica guardada?",
      answer:
        "No servidor, em um cofre criptografado. A tela mostra só os 4 últimos caracteres, e você pode remover a chave quando quiser.",
    },
    {
      question: "A chave não foi aceita. O que fazer?",
      answer:
        "Confira se copiou a chave inteira, sem espaços, e se ela continua ativa na Runware. Se a mensagem disser que a Runware está indisponível, tente de novo mais tarde.",
    },
  ],
  ctaTitle: "Pronto para começar?",
  ctaText: "Insira sua chave Runware para desbloquear o estúdio completo.",
  ctaButton: "Conectar chave Runware",
};

export const helpPricingMessages = defineMessages(ptBR, {
  "en-US": {
    heroBadge: "Real factory pricing",
    heroTitle: "Generate more, spend less.",
    heroText:
      "An AI image and video studio with no credit packs. You connect your Runware account and pay each generation's real price, straight to Runware.",
    startTitle: "Get started in 4 steps",
    steps: [
      {
        title: "Subscribe to a plan",
        text: "Pick Essential or Complete under Subscription. Prices are listed below.",
      },
      {
        title: "Create your Runware account",
        text: "Sign up at runware.ai and generate an API key.",
      },
      {
        title: "Add credits to Runware",
        text: "The balance stays in your Runware account. Palette Studio doesn't sell credits: you pay the studio's monthly subscription, and generations are charged straight to your Runware account.",
      },
      {
        title: "Connect the key",
        text: "Paste the key into Palette Studio. It's validated right away and your balance shows in the same window.",
      },
    ],
    plansTitle: "Subscription plans",
    plansText: "The subscription gives access to the studio. Each generation is charged separately, to your Runware account.",
    plansAction: "View subscription",
    providersTitle: "Providers",
    available: "Available",
    runwareText: "Image and video models, billed directly to your account.",
    openRunware: "Open runware.ai",
    comingSoon: "Coming soon: WaveSpeed",
    comingSoonText: "Not available yet.",
    featuresTitle: "What you can do in the studio",
    features: [
      {
        id: "uploads",
        title: "Uploads",
        text: "Attach images, videos or MP3 audio as references, or paste images with Ctrl+V. What's accepted varies by model.",
      },
      {
        id: "elements",
        title: "Elements",
        text: "Add characters, places and objects and mention them in the prompt with @ to keep them consistent.",
      },
      {
        id: "skills",
        title: "Skills",
        text: "Ready-made recipes that apply the prompt, mode and materials all at once.",
      },
      {
        id: "favorites",
        title: "Favorites",
        text: "Star a generation to find it later in My Favorites.",
      },
    ],
    faqTitle: "Frequently asked questions",
    faq: [
      {
        question: "How much does Palette Studio cost?",
        answer:
          "Palette Studio's monthly subscription, Essential or Complete, plus the price of each generation, paid to Runware directly from your account, with no markup.",
      },
      {
        question: "Where is my key stored?",
        answer:
          "On the server, in an encrypted vault. The screen shows only the last 4 characters, and you can remove the key whenever you like.",
      },
      {
        question: "The key was not accepted. What should I do?",
        answer:
          "Check that you copied the whole key, with no spaces, and that it's still active in Runware. If the message says Runware is unavailable, try again later.",
      },
    ],
    ctaTitle: "Ready to start?",
    ctaText: "Enter your Runware key to unlock the full studio.",
    ctaButton: "Connect Runware key",
  },
  "es-ES": {
    heroBadge: "Precio real de fábrica",
    heroTitle: "Genera más, gasta menos.",
    heroText:
      "Estudio de imagen y vídeo con IA sin paquetes de créditos. Conectas tu cuenta de Runware y pagas el precio real de cada generación, directamente a Runware.",
    startTitle: "Empieza en 4 pasos",
    steps: [
      {
        title: "Suscríbete a un plan",
        text: "Elige Esencial o Completo en Suscripción. Los precios están más abajo.",
      },
      {
        title: "Crea tu cuenta en Runware",
        text: "Regístrate en runware.ai y genera una clave de API.",
      },
      {
        title: "Añade créditos en Runware",
        text: "El saldo se queda en tu cuenta de Runware. Palette Studio no vende créditos: pagas la suscripción mensual del estudio, y las generaciones se cobran directamente en tu cuenta de Runware.",
      },
      {
        title: "Conecta la clave",
        text: "Pega la clave en Palette Studio. Se valida al momento y el saldo aparece en la misma ventana.",
      },
    ],
    plansTitle: "Planes de suscripción",
    plansText: "La suscripción da acceso al estudio. Cada generación se cobra aparte, en tu cuenta de Runware.",
    plansAction: "Ver suscripción",
    providersTitle: "Proveedores",
    available: "Disponible",
    runwareText: "Modelos de imagen y vídeo, cobrados directamente en tu cuenta.",
    openRunware: "Abrir runware.ai",
    comingSoon: "Próximamente: WaveSpeed",
    comingSoonText: "Todavía no está disponible.",
    featuresTitle: "Lo que puedes hacer en el estudio",
    features: [
      {
        id: "uploads",
        title: "Subidas",
        text: "Adjunta imágenes, vídeos o audio MP3 como referencia, o pega imágenes con Ctrl+V. Lo que se acepta varía según el modelo.",
      },
      {
        id: "elements",
        title: "Elementos",
        text: "Registra personajes, lugares y objetos y menciónalos en el prompt con @ para mantener la coherencia.",
      },
      {
        id: "skills",
        title: "Skills",
        text: "Recetas listas que aplican el prompt, el modo y los materiales de una vez.",
      },
      {
        id: "favorites",
        title: "Favoritos",
        text: "Marca la estrella de una generación para encontrarla después en Mis favoritos.",
      },
    ],
    faqTitle: "Preguntas frecuentes",
    faq: [
      {
        question: "¿Cuánto cuesta usar Palette Studio?",
        answer:
          "La suscripción mensual de Palette Studio, plan Esencial o Completo, más el precio de cada generación, pagado a Runware directamente desde tu cuenta, sin ningún recargo.",
      },
      {
        question: "¿Dónde se guarda mi clave?",
        answer:
          "En el servidor, en una bóveda cifrada. La pantalla muestra solo los 4 últimos caracteres, y puedes quitar la clave cuando quieras.",
      },
      {
        question: "La clave no fue aceptada. ¿Qué hago?",
        answer:
          "Comprueba que copiaste la clave completa, sin espacios, y que sigue activa en Runware. Si el mensaje dice que Runware no está disponible, inténtalo de nuevo más tarde.",
      },
    ],
    ctaTitle: "¿Listo para empezar?",
    ctaText: "Introduce tu clave de Runware para desbloquear el estudio completo.",
    ctaButton: "Conectar clave de Runware",
  },
});
