export default {
  nav: {
    download: { en: "Download", pt: "Baixar" },
    skip: { en: "Skip to content", pt: "Pular para o conteúdo" },
  },
  hero: {
    line1: { en: "Six agents.", pt: "Seis agentes." },
    line2: { en: "One window.", pt: "Uma janela." },
    sub: {
      en: "Claude, Codex, Gemini, Grok, Cursor and OpenCode in one desktop app, each on the plan you already pay for.",
      pt: "Claude, Codex, Gemini, Grok, Cursor e OpenCode num app desktop só, cada um no plano que você já paga.",
    },
    downloadFor: { en: "Download for {os}", pt: "Baixar para {os}" },
    downloadAny: { en: "Download", pt: "Baixar" },
    source: { en: "Source on GitHub", pt: "Código no GitHub" },
    pick: { en: "Choose an agent", pt: "Escolha um agente" },
  },
  clip: {
    app: {
      en: "A recording of Facet: the agent changes, Claude plans a change and carries it out, showing each diff, then four chats sit side by side",
      pt: "Gravação do Facet: o agente muda, o Claude planeja uma mudança e a executa, mostrando cada diff, e quatro conversas ficam lado a lado",
    },
    real: { en: "Real recording, with the waiting sped up.", pt: "Gravação real do app, com a espera acelerada." },
    play: { en: "Play the recording", pt: "Tocar a gravação" },
    pause: { en: "Pause the recording", pt: "Pausar a gravação" },
  },
  pass: {
    title: { en: "Pass a chat to another agent", pt: "Passe a conversa para outro agente" },
    body: {
      en: "Claude ran out, or Codex is better at this part? Pick who continues. The new chat opens in the same folder with the recent messages.",
      pt: "O limite do Claude acabou, ou o Codex é melhor nessa parte? Escolha quem continua. A conversa nova abre na mesma pasta, com as mensagens recentes.",
    },
    ask: { en: "parse() crashes on blank lines. Fix it.", pt: "O parse() quebra em linha vazia. Corrige." },
    hint: { en: "Drag the chat to another agent", pt: "Arraste a conversa para outro agente" },
    from: { en: "Picked up from {agent}", pt: "Continuando de onde o {agent} parou" },
    go: { en: "Pass the chat to {agent}", pt: "Passar a conversa para o {agent}" },
    folder: { en: "Same folder, recent messages included", pt: "Mesma pasta, com as mensagens recentes" },
  },
  crew: {
    title: { en: "You approve. They get to work.", pt: "Você aprova. Eles trabalham." },
    body: {
      en: "Give Claude a goal and it splits the work. Click a pet to change who does a task, then approve. A task stops when it needs you.",
      pt: "Dê um objetivo ao Claude e ele divide o trabalho. Clique num bichinho para trocar quem faz a tarefa e aprove. A tarefa para quando precisa de você.",
    },
    goal: { en: "Get linkvault ready to launch", pt: "Deixar o linkvault pronto para lançar" },
    lane1: { en: "Plan", pt: "Plano" },
    lane2: { en: "Running", pt: "Rodando" },
    lane3: { en: "Needs you", pt: "Precisa de você" },
    lane4: { en: "Done", pt: "Pronto" },
    task1: { en: "Launch FAQ", pt: "FAQ do lançamento" },
    task2: { en: "Announcement post", pt: "Post de anúncio" },
    task3: { en: "One-minute demo script", pt: "Roteiro da demo" },
    swap: { en: "{task}: {agent}. Change the agent", pt: "{task}: {agent}. Trocar o agente" },
    approve: { en: "Approve and run", pt: "Aprovar e rodar" },
    allow: { en: "Allow", pt: "Permitir" },
    write: { en: "Write demo.md", pt: "Criar demo.md" },
    waiting: { en: "Waiting for your approval", pt: "Esperando você aprovar" },
    working: { en: "Waiting for the team", pt: "Esperando o time" },
    needs: { en: "One task needs you", pt: "Uma tarefa precisa de você" },
    review: { en: "All back. Claude reviews what they did", pt: "Todos voltaram. O Claude revisa o que fizeram" },
    again: { en: "Start over", pt: "Recomeçar" },
    example: {
      en: "An example you can play with. No agent runs on this page.",
      pt: "Um exemplo para brincar. Nenhum agente roda nesta página.",
    },
  },
  dots: {
    title: { en: "Every dot is a token", pt: "Cada ponto é um token" },
    body: {
      en: "What Claude reads before your question, in the terminal and in Facet's Chat mode.",
      pt: "O que o Claude lê antes da sua pergunta, no terminal e no modo Conversa do Facet.",
    },
    terminal: { en: "Terminal", pt: "Terminal" },
    note: { en: "One dot per token. Measured with Opus.", pt: "Um ponto por token. Medido com o Opus." },
    code: {
      en: "In Code mode, editing a project and testing it cost {a} instead of {b}. A bigger refactor with tests and review cost {c} instead of {d}.",
      pt: "No modo Código, editar um projeto e testar custou {a} em vez de {b}. Uma refatoração maior, com testes e revisão, custou {c} em vez de {d}.",
    },
    codeNote: {
      en: "Both with Sonnet, against the claude CLI, at API prices, which is how plan limits are counted.",
      pt: "As duas com o Sonnet, contra a CLI claude, a preço de API, que é como os limites do plano são contados.",
    },
    method: { en: "How it was measured (Portuguese)", pt: "Como foi medido" },
  },
  day: {
    title: { en: "Say when. It shows up.", pt: "Diga a hora. Ele aparece." },
    body: {
      en: "A bot is one sentence with a time in it. Write yours and watch the sky.",
      pt: "Um bot é uma frase com horário. Escreva a sua e olhe o céu.",
    },
    label: { en: "What should the bot do, and when?", pt: "O que o bot faz, e quando?" },
    note: { en: "Bots run on your plan, while Facet is open.", pt: "Os bots rodam no seu plano, com o Facet aberto." },
    noTime: { en: "No time in it. It runs when you ask.", pt: "Sem horário na frase. Ele roda quando você pedir." },
    hourly: { en: "Every hour", pt: "A cada hora" },
    daily: { en: "Every day at {time}", pt: "Todo dia às {time}" },
    weekdays: { en: "Weekdays at {time}", pt: "Dias úteis às {time}" },
    sample1: { en: "Every weekday at 9am, sum up the new issues", pt: "Todo dia útil às 9h, resuma as issues novas" },
    sample2: { en: "Every day at 6pm, list what was merged", pt: "Todo dia às 18h, liste o que entrou na main" },
    sample3: {
      en: "Every day at 11pm, look for broken links in the docs",
      pt: "Todo dia às 23h, procure links quebrados na documentação",
    },
  },
  faq: {
    title: { en: "Ask the duck", pt: "Pergunte ao pato" },
    plan: {
      q: { en: "Does it use my plan or an API key?", pt: "Usa meu plano ou uma chave de API?" },
      a: {
        en: "Your plan. Facet never calls the model APIs: it runs each vendor's official CLI as a child process, and each agent runs on your own paid plan with that vendor, as its terms allow. You sign in with each CLI's own command.",
        pt: "Seu plano. O Facet nunca chama as APIs dos modelos: ele roda a CLI oficial de cada fornecedor como processo filho, e cada agente roda no seu plano pago com o fornecedor, como os termos dele permitem. O login é feito pelo comando de cada CLI.",
      },
    },
    ready: {
      q: { en: "Do all six agents work the same?", pt: "Os seis agentes funcionam igual?" },
      a: {
        en: "Not yet. Claude and Codex are the most tested. Gemini, Grok, Cursor and OpenCode are in beta, still being tested.",
        pt: "Ainda não. Claude e Codex são os mais testados. Gemini, Grok, Cursor e OpenCode estão em beta, ainda em teste.",
      },
    },
    missing: {
      q: {
        en: "What's missing compared to the Claude desktop app?",
        pt: "O que fica de fora em relação ao app desktop do Claude?",
      },
      a: {
        en: "Projects, Artifacts, connectors, cloud memory and claude.ai's voice mode. They depend on the claude.ai service, and Facet only talks to the official CLIs.",
        pt: "Projects, Artifacts, conectores, memória na nuvem e o modo de voz do claude.ai. Eles dependem do serviço claude.ai, e o Facet só conversa com as CLIs oficiais.",
      },
    },
    platforms: {
      q: { en: "Which systems does it run on?", pt: "Em quais sistemas roda?" },
      a: {
        en: "Windows (NSIS and MSI), Linux (AppImage, .deb and .rpm) and macOS (Apple Silicon and Intel, as .dmg). macOS builds are not notarized: on first launch, open System Settings > Privacy & Security and choose Open Anyway.",
        pt: "Windows (NSIS e MSI), Linux (AppImage, .deb e .rpm) e macOS (Apple Silicon e Intel, em .dmg). As builds do macOS não são notarizadas: na primeira abertura, abra Ajustes do Sistema > Privacidade e Segurança e escolha Abrir Mesmo Assim.",
      },
    },
    price: {
      q: { en: "Is it free? What's the license?", pt: "É grátis? Qual a licença?" },
      a: {
        en: "Free and open source under the MIT license. The agents themselves still run on whatever plan you pay each vendor.",
        pt: "Grátis e open source, com licença MIT. Os agentes continuam rodando no plano que você paga a cada fornecedor.",
      },
    },
    privacy: {
      q: { en: "What about my data and my logins?", pt: "E meus dados e meus logins?" },
      a: {
        en: "Your chat history is kept in a local SQLite database on your machine. Facet never reads your auth tokens: each CLI keeps its own login. Your messages still go to each vendor through its CLI, as they would in the terminal.",
        pt: "O histórico das conversas fica num banco SQLite local, na sua máquina. O Facet nunca lê seus tokens de login: cada CLI guarda o próprio. Suas mensagens continuam indo a cada fornecedor pela CLI dele, como iriam no terminal.",
      },
    },
    import: {
      q: { en: "Can I bring my old chats?", pt: "Dá para trazer minhas conversas antigas?" },
      a: {
        en: "Yes. Chats from Claude Code and Codex can be imported, and each one continues in its original folder. The CLIs' own files are only read, never changed.",
        pt: "Dá. Conversas do Claude Code e do Codex podem ser importadas, e cada uma continua na pasta de origem. Os arquivos das próprias CLIs só são lidos, nunca alterados.",
      },
    },
    usage: {
      q: { en: "Can I see how much of my plan is left?", pt: "Dá para ver quanto resta do meu plano?" },
      a: {
        en: "For Claude and Codex, yes: the 5-hour and weekly windows, as their CLIs report them, always in sight at the foot of the chat list. OpenCode shows the week's tokens and cost.",
        pt: "Do Claude e do Codex, sim: as janelas de 5 horas e semanal, como as CLIs informam, sempre à vista no pé da lista de conversas. O OpenCode mostra os tokens e o custo da semana.",
      },
    },
    phone: {
      q: { en: "Can I continue from my phone?", pt: "Dá para continuar pelo celular?" },
      a: {
        en: "Claude chats, yes. Turn on Remote Control in the chat's menu and continue in the Claude app or at claude.ai/code. Your computer has to stay on, because the chat keeps running there.",
        pt: "Conversas do Claude, sim. Ligue o Remote Control no menu da conversa e continue pelo app do Claude ou em claude.ai/code. O computador precisa ficar ligado, porque a conversa continua rodando nele.",
      },
    },
  },
  footer: {
    title: { en: "Bring your agents.", pt: "Traga seus agentes." },
    rest: { en: "Facet is free and open source.", pt: "O Facet é grátis e open source." },
    systems: { en: "Linux, Windows and macOS", pt: "Linux, Windows e macOS" },
    tagline: { en: "Desktop app for AI agent CLIs", pt: "App desktop para CLIs de agentes de IA" },
    legal: {
      en: "Facet is not affiliated with Anthropic, OpenAI, Google, xAI, Anysphere or the OpenCode team. Everyone uses their own accounts and follows each service's terms.",
      pt: "O Facet não tem vínculo com Anthropic, OpenAI, Google, xAI, Anysphere nem com o time do OpenCode. Cada pessoa usa as próprias contas e segue os termos de cada serviço.",
    },
    issues: { en: "Report an issue", pt: "Relatar um problema" },
    releases: { en: "Releases", pt: "Releases" },
    licenseLink: { en: "MIT license", pt: "Licença MIT" },
  },
  notFound: {
    title: { en: "Page not found", pt: "Página não encontrada" },
    back: { en: "Go to the Facet home page", pt: "Ir para a página inicial do Facet" },
  },
};
