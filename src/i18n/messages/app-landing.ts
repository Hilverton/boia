import { defineMessages } from "../define.ts";

const ptBR = {
  meta: {
    title: "Palette Studio: o mesmo rosto em todas as cenas",
    description: (price: string) =>
      `Crie imagens e vídeos com IA e reaproveite personagens, locações e objetos. Planos a partir de ${price}.`,
  },
  brand: {
    logoAlt: "Palette Studio",
  },
  actions: {
    primary: "Criar conta",
    secondary: "Entrar",
  },
  hero: {
    title: "Seu personagem, igual em toda cena.",
    lead: "Guarde o personagem uma vez e chame pelo @ no próximo prompt.",
  },
  demo: {
    label: "Experimente citar um elemento",
    groupLabel: "Elementos para citar no prompt",
    promptPrefix: "Na próxima cena, coloque",
    promptEmpty: "quem você quiser",
    promptSuffix: ".",
    caption: "Estes três foram cadastrados no Palette Studio.",
    help: "Toque num @ para trocar.",
    chips: [
      {
        key: "personagem",
        tag: "@personagem",
        alt: "Personagem gerado: cachorro em 3D",
      },
      {
        key: "locacao",
        tag: "@locação",
        alt: "Locação gerada: sala de estar em vários ângulos",
      },
      {
        key: "objeto",
        tag: "@objeto",
        alt: "Objeto gerado: carrinho vermelho",
      },
    ],
  },
  nav: {
    label: "Seções",
    items: [
      { label: "Como funciona", href: "#como-funciona" },
      { label: "Planos", href: "#planos" },
      { label: "Perguntas", href: "#perguntas" },
    ],
  },
  pain: {
    title: "Você acerta o rosto. Na cena seguinte, ele muda.",
    items: [
      { title: "Outra pessoa a cada vez", text: "Sem uma referência fixa, o rosto varia de uma cena para outra." },
      { title: "Cada tentativa é paga", text: "Gerar de novo para acertar o rosto custa outra geração." },
      { title: "Referências perdidas", text: "A imagem que funcionou some entre pastas e abas." },
    ],
  },
  elements: {
    title: "Monte seu elenco uma vez.",
    shot: {
      alt: "Tela Meus Elementos: cachorro, gata, carrinho, sala, pote de biscoitos, mesa e almofadas, todos aprovados.",
    },
    features: [
      { title: "Elementos", text: "Personagens, locações e objetos, cada um com seu @." },
      { title: "Skills", text: "Receitas prontas para repetir um resultado. No plano Completo." },
      { title: "Projetos", text: "Uma pasta para cada produção." },
      { title: "Galeria", text: "Tudo o que você gerou, num lugar só." },
    ],
  },
  trust: {
    title: "O saldo das gerações continua seu.",
    items: [
      { title: "Sua chave, guardada", text: "A chave Runware fica no Supabase Vault." },
      { title: "Cobrança na origem", text: "Quem cobra cada geração é a Runware, na sua conta." },
      { title: "Nada de créditos nossos", text: "O dinheiro das gerações não passa pelo Palette Studio." },
    ],
  },
  cost: {
    title: "Assine o estúdio. Pague as gerações à Runware.",
    text: "A mensalidade libera o estúdio. As gerações saem do seu saldo na Runware, e o preço mostrado é uma estimativa pelos valores que ela publica.",
    note: "Você assina dentro do estúdio, depois de criar a conta.",
  },
  steps: {
    title: "Do cadastro à primeira cena.",
    items: [
      { title: "Crie sua conta", text: "Nome, e-mail e senha." },
      { title: "Escolha o plano", text: "Essencial ou Completo, assinado dentro do estúdio." },
      { title: "Abra sua conta na Runware", text: "Em runware.ai, coloque créditos e gere uma chave de API." },
      { title: "Cole a chave e gere", text: "Conecte a chave no estúdio e comece." },
    ],
  },
  faq: {
    title: "Antes de assinar",
    items: [
      {
        question: "Preciso de chave Runware?",
        answer: "Sim. Cada geração é cobrada na sua conta Runware, então é nela que você conecta a chave.",
      },
      {
        question: "O Palette Studio cobra mensalidade?",
        answer: (essencial: string, completo: string, manageBody: string) =>
          `Sim: ${essencial} no plano Essencial ou ${completo} no Completo. ${manageBody}`,
      },
      {
        question: "As gerações estão incluídas na assinatura?",
        answer: "Não. Cada geração é cobrada à parte pela Runware, do saldo da sua conta.",
      },
    ],
  },
  closing: {
    title: "Quem vai estar na sua primeira cena?",
    text: "Crie a conta, escolha um plano e cadastre seu primeiro personagem.",
  },
  footer: {
    text: "Imagem e vídeo com IA, com o mesmo elenco.",
    navLabel: "Rodapé",
    mcpLink: "Usar com Claude, ChatGPT ou Gemini",
  },
};

export const landingMessages = defineMessages(ptBR, {
  "en-US": {
    meta: {
      title: "Palette Studio: the same face in every scene",
      description: (price: string) =>
        `Create images and videos with AI and reuse characters, locations and objects. Plans starting at ${price}.`,
    },
    brand: {
      logoAlt: "Palette Studio",
    },
    actions: {
      primary: "Create account",
      secondary: "Sign in",
    },
    hero: {
      title: "Your character, the same in every scene.",
      lead: "Save the character once and call it with @ in your next prompt.",
    },
    demo: {
      label: "Try mentioning an element",
      groupLabel: "Elements to mention in the prompt",
      promptPrefix: "In the next scene, put",
      promptEmpty: "whoever you want",
      promptSuffix: ".",
      caption: "These three were registered in Palette Studio.",
      help: "Tap an @ to switch.",
      chips: [
        {
          key: "personagem",
          tag: "@character",
          alt: "Generated character: 3D dog",
        },
        {
          key: "locacao",
          tag: "@location",
          alt: "Generated location: living room from multiple angles",
        },
        {
          key: "objeto",
          tag: "@object",
          alt: "Generated object: red toy car",
        },
      ],
    },
    nav: {
      label: "Sections",
      items: [
        { label: "How it works", href: "#como-funciona" },
        { label: "Plans", href: "#planos" },
        { label: "Questions", href: "#perguntas" },
      ],
    },
    pain: {
      title: "You get the face right. In the next scene, it changes.",
      items: [
        { title: "A different person each time", text: "Without a fixed reference, the face varies from one scene to the next." },
        { title: "Every attempt costs", text: "Generating again to get the face right costs another generation." },
        { title: "Lost references", text: "The image that worked gets lost among folders and tabs." },
      ],
    },
    elements: {
      title: "Build your cast once.",
      shot: {
        alt: "My Elements screen: dog, cat, toy car, living room, cookie jar, table and cushions, all approved.",
      },
      features: [
        { title: "Elements", text: "Characters, locations and objects, each with its own @." },
        { title: "Skills", text: "Ready-made recipes to repeat a result. On the Complete plan." },
        { title: "Projects", text: "One folder for each production." },
        { title: "Gallery", text: "Everything you've generated, in one place." },
      ],
    },
    trust: {
      title: "The generation balance stays yours.",
      items: [
        { title: "Your key, kept safe", text: "The Runware key stays in Supabase Vault." },
        { title: "Billed at the source", text: "Runware charges every generation directly to your account." },
        { title: "No credits of our own", text: "Generation money never passes through Palette Studio." },
      ],
    },
    cost: {
      title: "Subscribe to the studio. Pay generations to Runware.",
      text: "The subscription unlocks the studio. Generations come out of your Runware balance, and the price shown is an estimate based on the values it publishes.",
      note: "You subscribe inside the studio, after creating your account.",
    },
    steps: {
      title: "From sign-up to your first scene.",
      items: [
        { title: "Create your account", text: "Name, email and password." },
        { title: "Choose your plan", text: "Essential or Complete, subscribed inside the studio." },
        { title: "Open your Runware account", text: "At runware.ai, add credits and generate an API key." },
        { title: "Paste the key and generate", text: "Connect the key in the studio and start." },
      ],
    },
    faq: {
      title: "Before you subscribe",
      items: [
        {
          question: "Do I need a Runware key?",
          answer: "Yes. Every generation is billed to your Runware account, so that's where you connect the key.",
        },
        {
          question: "Does Palette Studio charge a monthly fee?",
          answer: (essencial: string, completo: string, manageBody: string) =>
            `Yes: ${essencial} on the Essential plan or ${completo} on Complete. ${manageBody}`,
        },
        {
          question: "Are generations included in the subscription?",
          answer: "No. Each generation is billed separately by Runware, from your account balance.",
        },
      ],
    },
    closing: {
      title: "Who will be in your first scene?",
      text: "Create your account, choose a plan and register your first character.",
    },
    footer: {
      text: "AI image and video, with the same cast.",
      navLabel: "Footer",
      mcpLink: "Use with Claude, ChatGPT or Gemini",
    },
  },
  "es-ES": {
    meta: {
      title: "Palette Studio: el mismo rostro en todas las escenas",
      description: (price: string) =>
        `Crea imágenes y videos con IA y reutiliza personajes, locaciones y objetos. Planes desde ${price}.`,
    },
    brand: {
      logoAlt: "Palette Studio",
    },
    actions: {
      primary: "Crear cuenta",
      secondary: "Iniciar sesión",
    },
    hero: {
      title: "Tu personaje, igual en cada escena.",
      lead: "Guarda el personaje una vez y llámalo con @ en el próximo prompt.",
    },
    demo: {
      label: "Prueba a mencionar un elemento",
      groupLabel: "Elementos para mencionar en el prompt",
      promptPrefix: "En la próxima escena, pon",
      promptEmpty: "a quien quieras",
      promptSuffix: ".",
      caption: "Estos tres fueron registrados en Palette Studio.",
      help: "Toca un @ para cambiar.",
      chips: [
        {
          key: "personagem",
          tag: "@personaje",
          alt: "Personaje generado: perro en 3D",
        },
        {
          key: "locacao",
          tag: "@locación",
          alt: "Locación generada: sala de estar en varios ángulos",
        },
        {
          key: "objeto",
          tag: "@objeto",
          alt: "Objeto generado: carrito rojo",
        },
      ],
    },
    nav: {
      label: "Secciones",
      items: [
        { label: "Cómo funciona", href: "#como-funciona" },
        { label: "Planes", href: "#planos" },
        { label: "Preguntas", href: "#perguntas" },
      ],
    },
    pain: {
      title: "Aciertas el rostro. En la siguiente escena, cambia.",
      items: [
        { title: "Otra persona cada vez", text: "Sin una referencia fija, el rostro varía de una escena a otra." },
        { title: "Cada intento se paga", text: "Generar de nuevo para acertar el rostro cuesta otra generación." },
        { title: "Referencias perdidas", text: "La imagen que funcionó se pierde entre carpetas y pestañas." },
      ],
    },
    elements: {
      title: "Arma tu elenco una vez.",
      shot: {
        alt: "Pantalla Mis Elementos: perro, gata, carrito, sala, frasco de galletas, mesa y cojines, todos aprobados.",
      },
      features: [
        { title: "Elementos", text: "Personajes, locaciones y objetos, cada uno con su @." },
        { title: "Skills", text: "Recetas listas para repetir un resultado. En el plan Completo." },
        { title: "Proyectos", text: "Una carpeta para cada producción." },
        { title: "Galería", text: "Todo lo que generaste, en un solo lugar." },
      ],
    },
    trust: {
      title: "El saldo de las generaciones sigue siendo tuyo.",
      items: [
        { title: "Tu clave, guardada", text: "La clave de Runware se guarda en Supabase Vault." },
        { title: "Cobro en origen", text: "Quien cobra cada generación es Runware, en tu cuenta." },
        { title: "Nada de créditos nuestros", text: "El dinero de las generaciones no pasa por Palette Studio." },
      ],
    },
    cost: {
      title: "Suscríbete al estudio. Paga las generaciones a Runware.",
      text: "La mensualidad desbloquea el estudio. Las generaciones salen de tu saldo en Runware, y el precio mostrado es una estimación según los valores que publica.",
      note: "Te suscribes dentro del estudio, después de crear la cuenta.",
    },
    steps: {
      title: "Del registro a la primera escena.",
      items: [
        { title: "Crea tu cuenta", text: "Nombre, correo y contraseña." },
        { title: "Elige el plan", text: "Esencial o Completo, suscrito dentro del estudio." },
        { title: "Abre tu cuenta en Runware", text: "En runware.ai, agrega créditos y genera una clave de API." },
        { title: "Pega la clave y genera", text: "Conecta la clave en el estudio y empieza." },
      ],
    },
    faq: {
      title: "Antes de suscribirte",
      items: [
        {
          question: "¿Necesito una clave de Runware?",
          answer: "Sí. Cada generación se cobra en tu cuenta de Runware, así que ahí conectas la clave.",
        },
        {
          question: "¿Palette Studio cobra mensualidad?",
          answer: (essencial: string, completo: string, manageBody: string) =>
            `Sí: ${essencial} en el plan Esencial o ${completo} en el Completo. ${manageBody}`,
        },
        {
          question: "¿Las generaciones están incluidas en la suscripción?",
          answer: "No. Cada generación la cobra Runware por separado, de tu saldo.",
        },
      ],
    },
    closing: {
      title: "¿Quién estará en tu primera escena?",
      text: "Crea la cuenta, elige un plan y registra tu primer personaje.",
    },
    footer: {
      text: "Imagen y video con IA, con el mismo elenco.",
      navLabel: "Pie de página",
      mcpLink: "Usar con Claude, ChatGPT o Gemini",
    },
  },
});
