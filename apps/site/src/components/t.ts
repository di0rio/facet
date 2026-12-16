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
  },
  mock: {
    newChat: { en: "New chat", pt: "Nova conversa" },
    ask: { en: "Ask {agent}…", pt: "Pergunte ao {agent}…" },
    add: { en: "Add a chat", pt: "Abrir conversa" },
    close: { en: "Close this chat", pt: "Fechar esta conversa" },
    switchTo: { en: "Open {agent} here", pt: "Abrir o {agent} aqui" },
    allow: { en: "Allow", pt: "Permitir" },
    deny: { en: "Deny", pt: "Negar" },
    allowed: { en: "Allowed: {title}", pt: "Permitido: {title}" },
    denied: { en: "Denied: {title}", pt: "Negado: {title}" },
    // Titles of the sample chats, one per agent.
    claude: { en: "Crash on blank lines", pt: "Erro em linha vazia" },
    codex: { en: "Tests for parse()", pt: "Testes do parse()" },
    gemini: { en: "What tokens() returns", pt: "O que tokens() devolve" },
    grok: { en: "Review the error text", pt: "Revisar texto de erro" },
    cursor: { en: "Rename to parseLine", pt: "Renomear para parseLine" },
    opencode: { en: "Write the changelog", pt: "Escrever o changelog" },
  },
  sample: {
    claudeAsk: { en: "parse() crashes on blank lines. Fix it.", pt: "O parse() quebra em linha vazia. Corrige." },
    claudeDone: {
      en: "Fixed. Blank lines now return null, and the tests pass.",
      pt: "Corrigido. Linha vazia agora devolve null, e os testes passam.",
    },
    claudeDenied: { en: "Okay, I left the file as it was.", pt: "Certo, deixei o arquivo como estava." },
    codexAsk: { en: "Write tests for parse().", pt: "Escreve testes para o parse()." },
    geminiAsk: { en: "What does tokens() return?", pt: "O que o tokens() devolve?" },
    geminiReply: {
      en: "An array with one token per word, each with the column it starts at. A blank line gives an empty array.",
      pt: "Um array com um token por palavra, cada um com a coluna onde começa. Linha vazia dá um array vazio.",
    },
    grokAsk: { en: "Is “invalid input” a good error?", pt: "“Entrada inválida” é um bom erro?" },
    grokReply: {
      en: "No. It doesn't say which line or what to change. Try: “Line 12 is empty. Remove it or add a value.”",
      pt: "Não. Não diz qual linha nem o que mudar. Tente: “A linha 12 está vazia. Apague ou preencha.”",
    },
    cursorAsk: { en: "Rename parse to parseLine everywhere.", pt: "Renomeia parse para parseLine em tudo." },
    opencodeAsk: { en: "Write the changelog for this fix.", pt: "Escreve o changelog dessa correção." },
    opencodeReply: {
      en: "Fixed: parse() no longer crashes on blank lines.",
      pt: "Corrigido: o parse() não quebra mais em linha vazia.",
    },
  },
  agents: {
    title: { en: "Every agent in its own colors.", pt: "Cada agente com suas cores." },
    rest: { en: "The whole window follows.", pt: "A janela inteira acompanha." },
    sub: {
      en: "Facet starts each official CLI as a child process. It never calls the model APIs and never reads your auth tokens: you sign in with the CLI's own command.",
      pt: "O Facet abre cada CLI oficial como processo filho. Ele nunca chama as APIs dos modelos e nunca lê seus tokens de login: você entra pelo comando da própria CLI.",
    },
    command: { en: "Runs", pt: "Roda" },
    signIn: { en: "Sign in with", pt: "Login com" },
    beta: { en: "beta", pt: "beta" },
    betaNote: {
      en: "Beta: runs in Facet, still being tested end to end.",
      pt: "Beta: roda no Facet, ainda em teste de ponta a ponta.",
    },
  },
  handoff: {
    title: { en: "Pass a chat to another agent", pt: "Passe a conversa para outro agente" },
    body: {
      en: "Claude ran out, or Codex is better at this part? Pick who continues. The new chat opens in the same folder with the recent messages.",
      pt: "O limite do Claude acabou, ou o Codex é melhor nessa parte? Escolha quem continua. A conversa nova abre na mesma pasta, com as mensagens recentes.",
    },
    one: { en: "Claude fixes the bug", pt: "Claude corrige o bug" },
    two: { en: "You pick Codex", pt: "Você escolhe o Codex" },
    three: { en: "Codex writes the test", pt: "Codex escreve o teste" },
    note: {
      en: "A real recording of the app. The waiting is cut and sped up.",
      pt: "Gravação real do app, em inglês. A espera foi cortada e acelerada.",
    },
    play: { en: "Play the recording", pt: "Tocar a gravação" },
    pause: { en: "Pause the recording", pt: "Pausar a gravação" },
  },
  savings: {
    title: { en: "Claude spends fewer tokens here.", pt: "Aqui o Claude gasta menos tokens." },
    rest: { en: "Your plan lasts longer.", pt: "Seu plano dura mais." },
    sub: {
      en: "Your plan has 5-hour and weekly limits, and every token sent to the model counts. Facet only sends what the chat needs. Measured with Claude, against the claude CLI, at API prices, which is how plan limits are counted.",
      pt: "Seu plano tem um limite de 5 horas e um semanal, e todo token enviado ao modelo conta. O Facet só manda o que a conversa precisa. Medido com o Claude, contra a CLI claude, a preço de API, que é como os limites do plano são contados.",
    },
    task: { en: "Task", pt: "Tarefa" },
    editLabel: { en: "Edit a project and test it", pt: "Editar um projeto e testar" },
    editHow: { en: "Code mode, 2 turns, Sonnet", pt: "Modo Código, 2 turnos, Sonnet" },
    refactorLabel: {
      en: "Refactor, add 4 commands with tests and review",
      pt: "Refatorar, criar 4 comandos com testes e revisar",
    },
    refactorHow: { en: "Code mode, 3 turns, Sonnet", pt: "Modo Código, 3 turnos, Sonnet" },
    contextLabel: { en: "Fixed context on every Chat turn", pt: "Contexto fixo em cada turno de Conversa" },
    contextHow: { en: "Chat mode, Opus, in tokens", pt: "Modo Conversa, Opus, em tokens" },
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
