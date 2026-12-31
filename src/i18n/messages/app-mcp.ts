import { defineMessages } from "../define.ts";

// Página pública /mcp: como conectar o Palette Studio a um assistente por MCP.
// Nomes de menu (Add, Connected Apps, Settings...) ficam em inglês, como na documentação de cada serviço.

const ptBR = {
  meta: {
    title: "Palette Studio: use com Claude, ChatGPT ou Gemini",
    description:
      "Conecte o Palette Studio ao seu assistente por MCP. Veja como conectar e o que dá para fazer.",
  },
  brand: {
    logoAlt: "Palette Studio",
  },
  actions: {
    primary: "Criar conta",
    secondary: "Entrar",
  },
  hero: {
    title: "Use o Palette Studio dentro do seu assistente.",
    lead: "Conecte sua conta por MCP e peça ao Claude, ao ChatGPT ou ao Gemini para cadastrar elementos, estimar custos e gerar imagens e vídeos.",
  },
  requirements: {
    title: "Antes de conectar",
    items: [
      {
        title: "Uma conta no app",
        text: "Crie a conta e entre. É com ela que o assistente trabalha.",
      },
      {
        title: "Chave Runware configurada",
        text: "Cole a chave da sua conta Runware no estúdio. Gerar gasta créditos dessa conta.",
      },
      {
        title: "Um plano pago",
        text: "Gerar e criar exigem o plano Essencial ou o Completo, assinado dentro do estúdio.",
      },
    ],
  },
  address: {
    label: "Endereço do servidor",
    hint: "Cole este endereço no seu assistente. Ele termina em /api/mcp.",
    copy: "Copiar endereço",
    copyCommand: "Copiar comando",
    copied: "Copiado.",
    copyFailed: "Não foi possível copiar. Selecione o texto e copie manualmente.",
    unavailable: "Endereço indisponível no momento. Tente de novo mais tarde.",
  },
  tabs: {
    label: "Escolha seu assistente",
    claude: "Claude",
    chatgpt: "ChatGPT",
    gemini: "Gemini",
  },
  claude: {
    title: "Claude no navegador ou no app desktop",
    steps: [
      "Abra claude.ai/customize/connectors.",
      "Clique em Add e depois em Add custom connector.",
      "Cole o endereço do servidor no campo URL e clique em Continue.",
      "Confira os dados e clique em Add.",
      "Clique em Connect e entre na sua conta do Palette Studio.",
    ],
    plans:
      "O plano Free permite um conector. No Team ou no Enterprise, o Owner adiciona o conector em Organization settings → Connectors, e cada membro clica em Connect.",
    codeTitle: "Claude Code",
    codeText:
      "Rode o comando no terminal. Depois, dentro do Claude Code, digite /mcp para autenticar.",
  },
  chatgpt: {
    title: "ChatGPT",
    steps: [
      "Abra chatgpt.com/plugins.",
      "Clique no botão + e escolha Add custom MCP server.",
      "Dê um nome, cole o endereço do servidor em Server URL e escolha a autenticação OAuth.",
      'Aceite o aviso marcando "I understand and want to continue".',
      "Clique em Create as a plugin e instale.",
    ],
    warning:
      "A disponibilidade depende do seu plano e das permissões do workspace. Pode ser preciso ativar o developer mode.",
  },
  gemini: {
    title: "Gemini app",
    restrictionsTitle: "Confira antes de começar",
    restrictions: [
      "Ter 18 anos ou mais.",
      "Estar nos Estados Unidos.",
      "Usar uma conta Google pessoal.",
      "Ter a atividade e o histórico ligados.",
      "Usar só em inglês.",
      "Configurar pela web, não pelo app.",
    ],
    steps: [
      "Abra gemini.google.com e vá em Settings → Connected Apps.",
      "Em Custom apps, clique em Add a custom app.",
      "Cole o endereço do servidor no campo URL e clique em Next.",
    ],
    cliTitle: "Gemini CLI",
    cliText:
      "Rode o comando no terminal. Depois, dentro do Gemini CLI, rode /mcp auth palette-studio.",
  },
  changes:
    "Os passos podem mudar conforme o provedor, o plano e a versão do app. Se a sua tela for diferente, siga a documentação do provedor.",
  capabilities: {
    title: "O que dá para fazer",
    text: "As ferramentas do Palette Studio que o assistente usa. Gerar gasta créditos da sua conta Runware; estimar não gasta nada.",
    groups: [
      { title: "Elementos", text: "Listar por tipo, status ou nome. Criar, editar e excluir." },
      { title: "Projetos", text: "Listar e criar." },
      { title: "Gerações", text: "Listar, ver detalhes, favoritar e mover entre projetos." },
      { title: "Arquivos", text: "Enviar imagem, vídeo ou áudio, ou importar por link público." },
      { title: "Geração", text: "Estimar o custo e gerar imagem ou vídeo, com até 8 referências." },
      { title: "Modelos e saldo", text: "Listar os modelos do catálogo Runware e ver seu saldo." },
    ],
    promptsTitle: "Exemplos de prompt",
    promptsText: "Copie um e cole no seu assistente. Troque o que estiver entre colchetes.",
    copyPrompt: "Copiar prompt",
    prompts: [
      "Liste meus personagens aprovados.",
      "Importe esta imagem pública: [link] e crie com ela um elemento de local chamado [nome].",
      "Estime o custo de uma imagem 16:9 com o modelo [modelo], antes de gerar.",
      "Gere uma cena com @personagem na @cenario, em 16:9.",
      "Qual é o saldo da minha conta Runware?",
    ],
  },
  faq: {
    title: "Perguntas frequentes",
    items: [
      {
        question: "Preciso de plano pago?",
        answer:
          "Sim. Gerar e criar exigem o plano Essencial ou o Completo, assinado dentro do estúdio.",
      },
      {
        question: "Preciso de chave Runware?",
        answer:
          "Sim. Cada geração é cobrada na sua conta Runware, por isso a chave precisa estar conectada no Palette Studio.",
      },
      {
        question: "O assistente pode gastar créditos sem eu perceber?",
        answer:
          "Gerar gasta créditos da sua conta Runware. Antes, o assistente pode usar a estimativa de custo, que não gasta nada.",
      },
      {
        question: "A assinatura inclui as gerações?",
        answer:
          "Não. A assinatura paga o acesso ao Palette Studio. Cada geração é cobrada à parte, na sua conta Runware.",
      },
      {
        question: "Os passos podem mudar?",
        answer:
          "Sim. Cada provedor muda menus e planos com o tempo, e o que vale é a documentação dele.",
      },
    ],
  },
  closing: {
    title: "Crie sua conta e conecte o primeiro assistente.",
    text: "Depois de entrar, cole o endereço do servidor no seu assistente.",
  },
  footer: {
    text: "Imagem e vídeo com IA, com o mesmo elenco.",
    navLabel: "Rodapé",
  },
  app: {
    requirements: "Precisa de uma chave Runware configurada e de um plano pago (Essencial ou Completo).",
    close: "Fechar",
  },
};

export const mcpMessages = defineMessages(ptBR, {
  "en-US": {
    meta: {
      title: "Palette Studio: use it with Claude, ChatGPT or Gemini",
      description:
        "Connect Palette Studio to your assistant over MCP. See how to connect and what you can do.",
    },
    brand: {
      logoAlt: "Palette Studio",
    },
    actions: {
      primary: "Create account",
      secondary: "Sign in",
    },
    hero: {
      title: "Use Palette Studio inside your assistant.",
      lead: "Connect your account over MCP and ask Claude, ChatGPT or Gemini to register elements, estimate costs and generate images and videos.",
    },
    requirements: {
      title: "Before you connect",
      items: [
        {
          title: "An account in the app",
          text: "Create the account and sign in. The assistant works with it.",
        },
        {
          title: "Runware key set up",
          text: "Paste your Runware key into the studio. Generations are charged to that Runware account.",
        },
        {
          title: "A paid plan",
          text: "Generating and creating need the Essential or Complete plan, subscribed inside the studio.",
        },
      ],
    },
    address: {
      label: "Server address",
      hint: "Paste this address into your assistant. It ends in /api/mcp.",
      copy: "Copy address",
      copyCommand: "Copy command",
      copied: "Copied.",
      copyFailed: "Could not copy. Select the text and copy it manually.",
      unavailable: "Address unavailable right now. Try again later.",
    },
    tabs: {
      label: "Choose your assistant",
      claude: "Claude",
      chatgpt: "ChatGPT",
      gemini: "Gemini",
    },
    claude: {
      title: "Claude on the web or the desktop app",
      steps: [
        "Open claude.ai/customize/connectors.",
        "Click Add, then Add custom connector.",
        "Paste the server address in the URL field and click Continue.",
        "Check the details and click Add.",
        "Click Connect and sign in to your Palette Studio account.",
      ],
      plans:
        "The Free plan allows one connector. On Team or Enterprise, the Owner adds it in Organization settings → Connectors, and each member clicks Connect.",
      codeTitle: "Claude Code",
      codeText:
        "Run the command in your terminal. Then, inside Claude Code, type /mcp to authenticate.",
    },
    chatgpt: {
      title: "ChatGPT",
      steps: [
        "Open chatgpt.com/plugins.",
        "Click the + button and choose Add custom MCP server.",
        "Enter a name, paste the server address in Server URL and choose OAuth authentication.",
        'Accept the warning by choosing "I understand and want to continue".',
        "Click Create as a plugin and install it.",
      ],
      warning:
        "Availability depends on your plan and your workspace permissions. You may need to turn on developer mode.",
    },
    gemini: {
      title: "Gemini app",
      restrictionsTitle: "Check before you start",
      restrictions: [
        "Be 18 or older.",
        "Be in the United States.",
        "Use a personal Google account.",
        "Keep activity and history turned on.",
        "Use English only.",
        "Set it up on the web, not in the app.",
      ],
      steps: [
        "Open gemini.google.com and go to Settings → Connected Apps.",
        "Under Custom apps, click Add a custom app.",
        "Paste the server address in the URL field and click Next.",
      ],
      cliTitle: "Gemini CLI",
      cliText:
        "Run the command in your terminal. Then, inside Gemini CLI, run /mcp auth palette-studio.",
    },
    changes:
      "Steps can change depending on the provider, your plan and the app version. If your screen looks different, follow the provider's documentation.",
    capabilities: {
      title: "What you can do",
      text: "The Palette Studio tools your assistant uses. Generating spends credits from your Runware account; estimating spends nothing.",
      groups: [
        { title: "Elements", text: "List by kind, status or name. Create, edit and delete." },
        { title: "Projects", text: "List and create." },
        { title: "Generations", text: "List, view details, favorite and move between projects." },
        { title: "Files", text: "Send an image, video or audio file, or import one from a public link." },
        { title: "Generation", text: "Estimate the cost, then generate an image or video with up to 8 references." },
        { title: "Models and balance", text: "List the Runware catalog models and check your balance." },
      ],
      promptsTitle: "Prompt examples",
      promptsText: "Copy one and paste it into your assistant. Replace what is in brackets.",
      copyPrompt: "Copy prompt",
      prompts: [
        "List my approved characters.",
        "Import this public image: [link] and create a location element called [name] from it.",
        "Estimate the cost of a 16:9 image with the [model] model before generating.",
        "Generate a scene with @character in the @location, 16:9.",
        "What is my Runware balance?",
      ],
    },
    faq: {
      title: "Frequently asked questions",
      items: [
        {
          question: "Do I need a paid plan?",
          answer:
            "Yes. Generating and creating need the Essential or Complete plan, subscribed inside the studio.",
        },
        {
          question: "Do I need a Runware key?",
          answer:
            "Yes. Each generation is charged to your Runware account, so the key must be connected in Palette Studio.",
        },
        {
          question: "Can the assistant spend credits without my noticing?",
          answer:
            "Generating spends credits from your Runware account. Before that, the assistant can use the cost estimate, which spends nothing.",
        },
        {
          question: "Does the subscription include generations?",
          answer:
            "No. The subscription pays for access to Palette Studio. Each generation is charged separately, to your Runware account.",
        },
        {
          question: "Can the steps change?",
          answer:
            "Yes. Each provider changes menus and plans over time, and its own documentation is what applies.",
        },
      ],
    },
    closing: {
      title: "Create your account and connect your first assistant.",
      text: "After signing in, paste the server address into your assistant.",
    },
    footer: {
      text: "AI image and video, with the same cast.",
      navLabel: "Footer",
    },
    app: {
      requirements: "Needs a Runware key set up and a paid plan (Essential or Complete).",
      close: "Close",
    },
  },
  "es-ES": {
    meta: {
      title: "Palette Studio: úsalo con Claude, ChatGPT o Gemini",
      description:
        "Conecta Palette Studio a tu asistente por MCP. Mira cómo conectarlo y qué puedes hacer.",
    },
    brand: {
      logoAlt: "Palette Studio",
    },
    actions: {
      primary: "Crear cuenta",
      secondary: "Entrar",
    },
    hero: {
      title: "Usa Palette Studio dentro de tu asistente.",
      lead: "Conecta tu cuenta por MCP y pide a Claude, ChatGPT o Gemini que registren elementos, estimen costes y generen imágenes y vídeos.",
    },
    requirements: {
      title: "Antes de conectar",
      items: [
        {
          title: "Una cuenta en la app",
          text: "Crea la cuenta e inicia sesión. Con ella trabaja el asistente.",
        },
        {
          title: "Clave de Runware configurada",
          text: "Pega tu clave de Runware en el estudio. Las generaciones se cobran a esa cuenta de Runware.",
        },
        {
          title: "Un plan de pago",
          text: "Generar y crear necesitan el plan Esencial o el Completo, suscrito dentro del estudio.",
        },
      ],
    },
    address: {
      label: "Dirección del servidor",
      hint: "Pega esta dirección en tu asistente. Termina en /api/mcp.",
      copy: "Copiar dirección",
      copyCommand: "Copiar comando",
      copied: "¡Copiado!",
      copyFailed: "No se pudo copiar. Selecciona el texto y cópialo a mano.",
      unavailable: "La dirección no está disponible ahora. Inténtalo más tarde.",
    },
    tabs: {
      label: "Elige tu asistente",
      claude: "Claude",
      chatgpt: "ChatGPT",
      gemini: "Gemini",
    },
    claude: {
      title: "Claude en el navegador o en la app de escritorio",
      steps: [
        "Abre claude.ai/customize/connectors.",
        "Haz clic en Add y luego en Add custom connector.",
        "Pega la dirección del servidor en el campo URL y haz clic en Continue.",
        "Revisa los datos y haz clic en Add.",
        "Haz clic en Connect e inicia sesión en tu cuenta de Palette Studio.",
      ],
      plans:
        "El plan Free permite un conector. En Team o Enterprise, el Owner lo añade en Organization settings → Connectors, y cada miembro hace clic en Connect.",
      codeTitle: "Claude Code",
      codeText:
        "Ejecuta el comando en la terminal. Después, dentro de Claude Code, escribe /mcp para autenticarte.",
    },
    chatgpt: {
      title: "ChatGPT",
      steps: [
        "Abre chatgpt.com/plugins.",
        "Haz clic en el botón + y elige Add custom MCP server.",
        "Escribe un nombre, pega la dirección del servidor en Server URL y elige la autenticación OAuth.",
        'Acepta el aviso marcando "I understand and want to continue".',
        "Haz clic en Create as a plugin e instálalo.",
      ],
      warning:
        "La disponibilidad depende de tu plan y de los permisos del workspace. Puede que tengas que activar el developer mode.",
    },
    gemini: {
      title: "Gemini app",
      restrictionsTitle: "Revisa antes de empezar",
      restrictions: [
        "Tener 18 años o más.",
        "Estar en Estados Unidos.",
        "Usar una cuenta personal de Google.",
        "Tener la actividad y el historial activados.",
        "Usar solo en inglés.",
        "Configurar desde la web, no desde la app.",
      ],
      steps: [
        "Abre gemini.google.com y ve a Settings → Connected Apps.",
        "En Custom apps, haz clic en Add a custom app.",
        "Pega la dirección del servidor en el campo URL y haz clic en Next.",
      ],
      cliTitle: "Gemini CLI",
      cliText:
        "Ejecuta el comando en la terminal. Después, dentro de Gemini CLI, ejecuta /mcp auth palette-studio.",
    },
    changes:
      "Los pasos pueden cambiar según el proveedor, tu plan y la versión de la app. Si tu pantalla es distinta, sigue la documentación del proveedor.",
    capabilities: {
      title: "Lo que puedes hacer",
      text: "Las herramientas de Palette Studio que usa tu asistente. Generar gasta créditos de tu cuenta de Runware; estimar no gasta nada.",
      groups: [
        { title: "Elementos", text: "Lista por tipo, estado o nombre. Crea, edita y elimina." },
        { title: "Proyectos", text: "Lista y crea." },
        { title: "Generaciones", text: "Lista, mira los detalles, marca como favorita y mueve entre proyectos." },
        { title: "Archivos", text: "Envía una imagen, un vídeo o un audio, o impórtalo desde un enlace público." },
        { title: "Generación", text: "Estima el coste y genera una imagen o un vídeo con hasta 8 referencias." },
        { title: "Modelos y saldo", text: "Lista los modelos del catálogo de Runware y consulta tu saldo." },
      ],
      promptsTitle: "Ejemplos de prompt",
      promptsText: "Copia uno y pégalo en tu asistente. Cambia lo que está entre corchetes.",
      copyPrompt: "Copiar prompt",
      prompts: [
        "Lista mis personajes aprobados.",
        "Importa esta imagen pública: [enlace] y crea con ella un elemento de localización llamado [nombre].",
        "Estima el coste de una imagen 16:9 con el modelo [modelo], antes de generar.",
        "Genera una escena con @personaje en la @escenario, en 16:9.",
        "¿Cuál es el saldo de mi cuenta de Runware?",
      ],
    },
    faq: {
      title: "Preguntas frecuentes",
      items: [
        {
          question: "¿Necesito un plan de pago?",
          answer:
            "Sí. Generar y crear necesitan el plan Esencial o el Completo, suscrito dentro del estudio.",
        },
        {
          question: "¿Necesito una clave de Runware?",
          answer:
            "Sí. Cada generación se cobra en tu cuenta de Runware, así que la clave tiene que estar conectada en Palette Studio.",
        },
        {
          question: "¿El asistente puede gastar créditos sin que me dé cuenta?",
          answer:
            "Generar gasta créditos de tu cuenta de Runware. Antes, el asistente puede usar la estimación de coste, que no gasta nada.",
        },
        {
          question: "¿La suscripción incluye las generaciones?",
          answer:
            "No. La suscripción paga el acceso a Palette Studio. Cada generación se cobra aparte, en tu cuenta de Runware.",
        },
        {
          question: "¿Los pasos pueden cambiar?",
          answer:
            "Sí. Cada proveedor cambia menús y planes con el tiempo, y lo que vale es su documentación.",
        },
      ],
    },
    closing: {
      title: "Crea tu cuenta y conecta el primer asistente.",
      text: "Después de iniciar sesión, pega la dirección del servidor en tu asistente.",
    },
    footer: {
      text: "Imagen y vídeo con IA, con el mismo reparto.",
      navLabel: "Pie de página",
    },
    app: {
      requirements: "Necesitas una clave de Runware configurada y un plan de pago (Esencial o Completo).",
      close: "Cerrar",
    },
  },
});
