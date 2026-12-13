export default {
  // Each section opens on a step of one chat turn, so the page reads as a reply coming in.
  turn: {
    agents: { en: "Picking an agent", pt: "Escolhendo o agente" },
    how: { en: "Starting the CLI", pt: "Abrindo a CLI" },
    features: { en: "Thinking", pt: "Pensando" },
    savings: { en: "Counting tokens", pt: "Contando tokens" },
    faq: { en: "Done", pt: "Pronto" },
  },
  nav: {
    agents: { en: "Agents", pt: "Agentes" },
    how: { en: "How it works", pt: "Como funciona" },
    savings: { en: "Savings", pt: "Economia" },
    download: { en: "Download", pt: "Baixar" },
    skip: { en: "Skip to content", pt: "Pular para o conteúdo" },
    github: { en: "Facet on GitHub", pt: "Facet no GitHub" },
  },
  hero: {
    line1: { en: "Six agents.", pt: "Seis agentes." },
    line2: { en: "One window.", pt: "Uma janela." },
    sub: {
      en: "Claude, Codex, Gemini, Grok, Cursor and OpenCode in one desktop app. Each runs through its official CLI, on the plan you already pay for.",
      pt: "Claude, Codex, Gemini, Grok, Cursor e OpenCode num app desktop só. Cada um roda pela CLI oficial, no plano que você já paga.",
    },
    downloadFor: { en: "Download for {os}", pt: "Baixar para {os}" },
    downloadAny: { en: "Download", pt: "Baixar" },
    source: { en: "View source on GitHub", pt: "Ver código-fonte no GitHub" },
    meta: {
      en: "Free and open source · MIT · Linux, Windows and macOS",
      pt: "Grátis e open source · MIT · Linux, Windows e macOS",
    },
    pick: { en: "Show {name}", pt: "Mostrar {name}" },
  },
  mock: {
    newChat: { en: "New chat", pt: "Nova conversa" },
    hello: { en: "Hello", pt: "Olá" },
    help: { en: "How can I help?", pt: "Como posso ajudar?" },
    ask: { en: "Ask anything…", pt: "Pergunte qualquer coisa…" },
    chat: { en: "Chat", pt: "Conversa" },
    code: { en: "Code", pt: "Código" },
    settings: { en: "Settings", pt: "Configurações" },
    allow: { en: "Allow", pt: "Permitir" },
    deny: { en: "Deny", pt: "Negar" },
    asks: { en: "{agent} asks for permission", pt: "{agent} pede permissão" },
    allowed: { en: "Allowed: {title}", pt: "Permitido: {title}" },
    denied: { en: "Denied: {title}", pt: "Negado: {title}" },
    again: { en: "Show again", pt: "Mostrar de novo" },
    model: { en: "Model", pt: "Modelo" },
    effort: { en: "Reasoning effort", pt: "Esforço de raciocínio" },
    default: { en: "Default", pt: "Padrão" },
    low: { en: "Low", pt: "Baixo" },
    medium: { en: "Medium", pt: "Médio" },
    high: { en: "High", pt: "Alto" },
    // Taglines from the model menu Claude Code itself shows (src/catalog.rs in the app).
    infoDefault: { en: "Your Claude Code setting", pt: "A sua configuração do Claude Code" },
    infoFable: { en: "For your toughest challenges", pt: "Para os desafios mais difíceis" },
    infoOpus: { en: "For complex work and everyday tasks", pt: "Para trabalho complexo e o dia a dia" },
    infoSonnet: { en: "Most efficient for simpler tasks", pt: "O mais eficiente para tarefas simples" },
    infoHaiku: { en: "Fastest for quick answers", pt: "O mais rápido para respostas rápidas" },
    provider: { en: "Provider", pt: "Fornecedor" },
    runsOn: { en: "Runs on", pt: "Roda na" },
  },
  statement: {
    text: {
      en: "Claude in one terminal. Codex in another. A tab for Gemini, a login for each, and no way to see them side by side. Facet puts every agent in one window, in its own colors, on the accounts you already have.",
      pt: "Claude num terminal. Codex em outro. Uma aba para o Gemini, um login para cada, e nenhum jeito de ver tudo lado a lado. O Facet põe todos os agentes numa janela, cada um com suas cores, nas contas que você já tem.",
    },
  },
  agents: {
    title: { en: "Every agent in its own colors", pt: "Cada agente com suas cores" },
    beta: { en: "Beta", pt: "Beta" },
    feed: { en: "Running now", pt: "Rodando agora" },
    // Alt text for the real screens shown laid back in the agents section.
    shotAlt: { en: "Facet's home screen on {name}", pt: "A tela inicial do Facet no {name}" },
    betaNote: {
      en: "Beta: runs in Facet, still being tested end to end.",
      pt: "Beta: roda no Facet, ainda em teste de ponta a ponta.",
    },
    sub: {
      en: "Pick an agent and the whole window follows: background, accent, message box border and mascot. Settings shows which CLIs are installed and signed in.",
      pt: "Escolha um agente e a janela inteira acompanha: fundo, destaque, borda da caixa de mensagem e mascote. As configurações mostram quais CLIs estão instaladas e com login feito.",
    },
  },
  how: {
    plans: { en: "Your own plans", pt: "Seus planos" },
    child: { en: "child processes", pt: "processos filhos" },
    title: { en: "The official CLIs, never the model APIs", pt: "As CLIs oficiais, nunca as APIs dos modelos" },
    sub: {
      en: "Facet starts each vendor's CLI as a child process and talks to it over ACP, or over claude's headless stream-json. Each CLI signs in with its own command. Facet never calls the model APIs and never reads your auth tokens.",
      pt: "O Facet abre a CLI de cada fornecedor como processo filho e conversa com ela por ACP, ou pelo stream-json headless do claude. Cada CLI faz login com o próprio comando. O Facet nunca chama as APIs dos modelos e nunca lê seus tokens de login.",
    },
  },
  features: {
    lead: {
      en: "Everything below runs like the app: press the keys or click around.",
      pt: "Tudo aqui embaixo funciona como no app: aperte as teclas ou clique.",
    },
    keysHint: { en: "Press the keys", pt: "Aperte as teclas" },
    keyAdd: { en: "Add a chat", pt: "Abrir conversa" },
    keySplit: { en: "Split", pt: "Dividir" },
    keyClose: { en: "Close", pt: "Fechar" },
    keyAgent: { en: "Switch agent", pt: "Trocar agente" },
    title: { en: "Built for long sessions next to your editor", pt: "Feito para sessões longas do lado do editor" },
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
    terminal: { en: "Terminal", pt: "Terminal" },
    perTurn: {
      en: "tokens of fixed context sent on every turn (Opus)",
      pt: "tokens de contexto fixo enviados a cada turno (Opus)",
    },
    mcp: { en: "MCP servers", pt: "Servidores MCP" },
    plugins: { en: "Plugins", pt: "Plugins" },
    files: { en: "Project files", pt: "Arquivos do projeto" },
    left: { en: "Left out in Chat mode", pt: "Ficam de fora no modo Conversa" },
    modelsTitle: { en: "Models and effort per agent", pt: "Modelo e esforço por agente" },
    modelsBody: {
      en: "Each agent keeps its own model and effort. Facet never changes your preferences.",
      pt: "Cada agente guarda o próprio modelo e esforço. O Facet nunca muda suas preferências.",
    },
  },
  savings: {
    title: { en: "Fewer tokens than the terminal", pt: "Menos tokens que o terminal" },
    sub: {
      en: "Your plan has 5-hour and weekly limits, and every token sent to the model counts. Facet only sends what the chat needs. Measured with the official CLIs, at API prices, which is how plan limits are counted.",
      pt: "Seu plano tem um limite de 5 horas e um semanal, e todo token enviado ao modelo conta. O Facet só manda o que a conversa precisa. Medido com as CLIs oficiais, a preço de API, que é como os limites do plano são contados.",
    },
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
    kicker: { en: "FAQ", pt: "Perguntas" },
    title: { en: "Common questions", pt: "Perguntas frequentes" },
    sub: {
      en: "Short answers, taken from the project's own docs.",
      pt: "Respostas curtas, tiradas da documentação do próprio projeto.",
    },
    moreCta: { en: "Open an issue on GitHub", pt: "Abra uma issue no GitHub" },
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
        en: "Claude, Codex, Gemini, Grok, Cursor and OpenCode. Claude and Codex are the tested ones. Gemini, Grok, Cursor and OpenCode run in Facet but are still being tested end to end, so they carry a Beta tag.",
        pt: "Claude, Codex, Gemini, Grok, Cursor e OpenCode. Claude e Codex são os testados. Gemini, Grok, Cursor e OpenCode rodam no Facet, mas ainda estão em teste de ponta a ponta, por isso levam a tag Beta.",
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
    tagline: { en: "Six agents. One window.", pt: "Seis agentes. Uma janela." },
    legal: {
      en: "Facet is not affiliated with Anthropic, OpenAI, Google, xAI, Anysphere or the OpenCode team. Everyone uses their own accounts and follows each service's terms.",
      pt: "O Facet não tem vínculo com Anthropic, OpenAI, Google, xAI, Anysphere nem com o time do OpenCode. Cada pessoa usa as próprias contas e segue os termos de cada serviço.",
    },
    product: { en: "Product", pt: "Produto" },
    project: { en: "Project", pt: "Projeto" },
    github: { en: "GitHub", pt: "GitHub" },
    releases: { en: "Releases", pt: "Releases" },
    licenseLink: { en: "MIT license", pt: "Licença MIT" },
    copyright: {
      en: "© {year} Facet. Open source under the MIT license.",
      pt: "© {year} Facet. Open source sob a licença MIT.",
    },
  },
  notFound: {
    title: { en: "Page not found", pt: "Página não encontrada" },
    back: { en: "Go to the Facet home page", pt: "Ir para a página inicial do Facet" },
  },
};
