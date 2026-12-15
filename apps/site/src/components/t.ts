export default {
  nav: {
    skip: { en: "Skip to content", pt: "Pular para o conteúdo" },
  },
  hero: {
    title: {
      en: "Claude, Codex, Gemini, Grok, Cursor and OpenCode in one desktop app",
      pt: "Claude, Codex, Gemini, Grok, Cursor e OpenCode num app desktop só",
    },
    sub: {
      en: "Facet runs each agent's official CLI, on the plan you already pay for.",
      pt: "O Facet roda a CLI oficial de cada agente, no plano que você já paga.",
    },
    downloadFor: { en: "Download for {os}", pt: "Baixar para {os}" },
    downloadAny: { en: "Download", pt: "Baixar" },
    source: { en: "Source on GitHub", pt: "Código no GitHub" },
    meta: {
      en: "Free and open source · MIT · Linux, Windows and macOS",
      pt: "Grátis e open source · MIT · Linux, Windows e macOS",
    },
    shotAlt: {
      en: "A new chat in Facet, with Claude picked in the message box",
      pt: "Uma conversa nova no Facet, com o Claude escolhido na caixa de mensagem",
    },
  },
  agents: {
    title: { en: "Agents", pt: "Agentes" },
    sub: {
      en: "Facet starts each CLI as a child process. It never calls the model APIs and never reads your auth tokens: you sign in with the CLI's own command.",
      pt: "O Facet abre cada CLI como processo filho. Ele nunca chama as APIs dos modelos e nunca lê seus tokens de login: você entra pelo comando da própria CLI.",
    },
    agent: { en: "Agent", pt: "Agente" },
    command: { en: "Runs", pt: "Roda" },
    signIn: { en: "Sign in", pt: "Login" },
    beta: { en: "beta", pt: "beta" },
    betaNote: {
      en: "Beta: runs in Facet, still being tested end to end.",
      pt: "Beta: roda no Facet, ainda em teste de ponta a ponta.",
    },
  },
  features: {
    title: { en: "What it does", pt: "O que ele faz" },
    chatTitle: { en: "Lean chat", pt: "Conversa enxuta" },
    chatBody: {
      en: "In Chat mode the agents run without your MCP servers, plugins and project files, so each turn costs a fraction of the tokens.",
      pt: "No modo Conversa os agentes rodam sem seus servidores MCP, plugins e arquivos de projeto, então cada turno custa uma fração dos tokens.",
    },
    codeTitle: { en: "Code mode", pt: "Modo Código" },
    codeBody: {
      en: "The agent works in a folder you pick, optionally in its own git worktree, and asks before running tools, with a diff for edits.",
      pt: "O agente trabalha numa pasta que você escolhe, se quiser numa worktree própria, e pede antes de rodar ferramentas, com diff nas edições.",
    },
    splitTitle: { en: "Side by side", pt: "Lado a lado" },
    splitBody: {
      en: "Up to 4 chats at once, each tinted by its own agent. Ctrl+T adds one and Ctrl+\\ splits (⌘ on macOS). The layout comes back when you reopen the app.",
      pt: "Até 4 conversas ao mesmo tempo, cada uma com a cor do seu agente. Ctrl+T abre uma e Ctrl+\\ divide (⌘ no macOS). O layout volta quando você reabre o app.",
    },
    modelsTitle: { en: "Models and effort per agent", pt: "Modelo e esforço por agente" },
    modelsBody: {
      en: "Each agent keeps its own model and effort. Facet never changes your preferences.",
      pt: "Cada agente guarda o próprio modelo e esforço. O Facet nunca muda suas preferências.",
    },
  },
  savings: {
    title: { en: "Claude uses fewer tokens than in the terminal", pt: "O Claude gasta menos tokens que no terminal" },
    sub: {
      en: "Your plan has 5-hour and weekly limits, and every token sent to the model counts. Facet only sends what the chat needs. Measured with Claude, against the claude CLI, at API prices, which is how plan limits are counted.",
      pt: "Seu plano tem um limite de 5 horas e um semanal, e todo token enviado ao modelo conta. O Facet só manda o que a conversa precisa. Medido com o Claude, contra a CLI claude, a preço de API, que é como os limites do plano são contados.",
    },
    task: { en: "Task", pt: "Tarefa" },
    editLabel: { en: "Edit a project and test it", pt: "Editar um projeto e testar" },
    editHow: { en: "Code mode · 2 turns · Sonnet", pt: "Modo Código · 2 turnos · Sonnet" },
    refactorLabel: {
      en: "Refactor, add 4 commands with tests and review",
      pt: "Refatorar, criar 4 comandos com testes e revisar",
    },
    refactorHow: { en: "Code mode · 3 turns · Sonnet", pt: "Modo Código · 3 turnos · Sonnet" },
    contextLabel: { en: "Fixed context on every Chat turn", pt: "Contexto fixo em cada turno de Conversa" },
    contextHow: { en: "Chat mode · Opus · tokens", pt: "Modo Conversa · Opus · tokens" },
    method: { en: "How it was measured (Portuguese)", pt: "Como foi medido" },
  },
  faq: {
    title: { en: "Common questions", pt: "Perguntas frequentes" },
    plan: {
      q: { en: "Does it use my plan or an API key?", pt: "Usa meu plano ou uma chave de API?" },
      a: {
        en: "Your plan. Facet never calls the model APIs: it runs each vendor's official CLI as a child process, and each agent runs on your own paid plan with that vendor, as its terms allow. You sign in with each CLI's own command.",
        pt: "Seu plano. O Facet nunca chama as APIs dos modelos: ele roda a CLI oficial de cada fornecedor como processo filho, e cada agente roda no seu plano pago com o fornecedor, como os termos dele permitem. O login é feito pelo comando de cada CLI.",
      },
    },
    agents: {
      q: { en: "Which agents work, and which are beta?", pt: "Quais agentes funcionam e quais estão em beta?" },
      a: {
        en: "Claude, Codex, Gemini, Grok, Cursor and OpenCode. Claude and Codex are the tested ones. Gemini, Grok, Cursor and OpenCode run in Facet but are still being tested end to end, so they are marked beta.",
        pt: "Claude, Codex, Gemini, Grok, Cursor e OpenCode. Claude e Codex são os testados. Gemini, Grok, Cursor e OpenCode rodam no Facet, mas ainda estão em teste de ponta a ponta, por isso aparecem como beta.",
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
    updates: {
      q: { en: "How do updates work?", pt: "Como funcionam as atualizações?" },
      a: {
        en: "After the first install, the app updates itself from GitHub Releases on Windows, Linux and macOS. You don't download the installer again.",
        pt: "Depois da primeira instalação, o app se atualiza sozinho pelas Releases do GitHub, no Windows, no Linux e no macOS. Você não baixa o instalador de novo.",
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
  },
  footer: {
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
