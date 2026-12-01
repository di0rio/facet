# Facet

Contexto para continuar o projeto em qualquer máquina sem precisar explicar tudo de novo.

## O que é e o que o usuário quer

Projeto pessoal sob licença MIT (o repo ainda está privado no GitHub; precisa ficar público para o auto update). Um **cliente desktop em Rust (Tauri) que substitui o Claude desktop** no uso do dia a dia. Na mesma interface, o usuário conversa com Claude, Codex, Gemini, Grok, Cursor e OpenCode, e cada agente usa o plano pago dele.

A ideia principal é o **chat**, não métricas. O uso e o limite de cada plano são um painel secundário (fase 6).

O visual deve ser **o mais próximo possível do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism)**: as 4 paletas, bordas finas, raios e a vial (barra de uso) no campo de mensagem.

O plano completo, as fases, a pesquisa e as fontes estão em [docs/PLANO.md](docs/PLANO.md). Leia esse arquivo antes de implementar qualquer fase.

## Decisões já tomadas (não reabrir sem motivo novo)

- **O Facet nunca chama as APIs dos modelos com o token do plano.** Desde fevereiro de 2026, os termos da Anthropic limitam o login dos planos Free/Pro/Max ao Claude Code e ao Claude.ai. Por isso o app roda as **CLIs oficiais** como processos filhos e conversa com elas pelo **ACP** (Agent Client Protocol, crate `agent-client-protocol`).
  - Gemini: ACP nativo.
  - Codex: adaptador `codex-acp`.
  - Claude: `claude` headless com `stream-json`, ou o adaptador `claude-agent-acp`. Na dúvida sobre os termos, usar o `claude` headless.
- Consequência aceita: o app usa o Claude Code, não o claude.ai. Projects, Artifacts, conectores, memória na nuvem e voz ficam de fora.
- **Tauri 2: backend em Rust, interface em HTML/CSS/JS puro em `ui/`.** O projeto começou em egui, mas o egui não faz os efeitos em que o visual do prism se apoia (blur de vidro, gradientes, sombras em camadas, animações), e o resultado ficou "feio, longe do prism" nas palavras do usuário. O usuário então escolheu Tauri para ficar **igual** ao prism. Toda a lógica (ACP, processos das CLIs, armazenamento) continua em Rust.
- Sem bundler e sem npm: `ui/` é servido como está (`build.frontendDist`). O prism também é JS e CSS puros. Só adicionar ferramenta de build se uma fase realmente precisar.
- As cores vêm do `style.css` do obsidian-prism (GPL-3.0). Só os valores foram reaproveitados. Se algum dia entrar código do prism (JS, CSS, shaders, sprites), o repo inteiro passa a ser GPL-3.0.
- **Nunca exibir dado inventado.** Sem agente conectado, a tela mostra o estado vazio; sem coletor, a vial mostra "—".
- O nome do app e do repo é **facet** (faceta de cristal, combinando com o prism; um app com várias faces).

## Estado atual

- Fase 0 concluída, já em Tauri: `ui/index.html`, `ui/style.css`, `ui/app.js`. Fonte Inter em `ui/fonts/`. Sidebar com o logo "CD" do portfólio, "Nova conversa" e "Conversas" (o seletor de paletas foi removido); tela inicial com saudação, aura radial que "respira" e campo de mensagem de vidro com a borda prismática do prism e o seletor de agente em pílula com mola. Agente e estado da sidebar ficam no `localStorage` (só preferência de tela). Enviar, anexar e buscar ficam desligados, com tooltip dizendo a fase (hoje só o anexo; ver fase 5 abaixo). O `src/main.rs` só abre a janela.
- Os valores visuais vêm do `style.css` do prism e das capturas em `assets/screenshots/` do repo dele: paletas, `blur(16px) saturate(140%)`, sombras dos menus, gradiente da borda prismática (135°, azul/roxo/vermelho) e as curvas `cubic-bezier(.22,1,.36,1)` e `cubic-bezier(.34,1.4,.64,1)`.
- O prism foi estudado a fundo (workbench rodando, estilos medidos, código lido). O resultado está em [docs/ANALISE-PRISM.md](docs/ANALISE-PRISM.md): medidas exatas, animações, motor de mola, ripple, mascotes, e a tabela do que falta no Facet com a ordem sugerida.
- Itens 1 e 2 da análise feitos: medidas do campo de mensagem, botão de enviar em pílula clara (invertido nas paletas claras), seletor com texto 11.5px e as curvas de hover e clique do prism.
- **Fase 1 feita** (2026-11-26). O Claude é o agente principal do usuário.
  - `src/chat.rs`: uma conversa por vez. Os comandos Tauri `send`, `cancel` e `reset` existem, e a resposta volta ao JS pelo evento `chat` (`delta`, `done`, `error`). Trocar de agente ou abrir uma nova conversa derruba a sessão e mata o processo.
  - `src/claude.rs`: roda `claude -p` em modo headless com stream-json, e o processo fica vivo entre os turnos. Parar envia o `control_request` de interrupt, que mantém o texto parcial no contexto. Se o processo morrer, o próximo prompt usa `--resume`. O processo roda num grupo próprio, e o `Drop` mata o grupo inteiro (hooks e servidores MCP do `claude`).
  - `src/acp.rs`: Gemini (`gemini --acp`) e Codex (`codex-acp`) pelo crate `agent-client-protocol` 5.6 (API v1). Os pedidos de permissão são negados até a fase 4.
  - Interface: markdown com `ui/vendor/marked.js` (18.2.0) e `ui/vendor/purify.js` (DOMPurify 3.4.17), sempre sanitizado. O agente fica fixo por conversa. Mensagens enviadas durante a resposta vão para uma fila, e ↑ com o campo vazio puxa a fila para editar.
  - Visual: mascote do Claude em `ui/mascot.js`, em pixel art própria, com piscar, "lendo" durante a resposta, dormir depois de 60s e arrastar e soltar com gravidade. A borda do campo de mensagem tem uma linha colorida e uma luz que segue o mouse.
- **Tema por agente**: `data-agent="claude|gemini|codex|grok"` no `<html>` tinge fundo, sidebar, card, aura, cor primária e a borda do campo (variáveis `--bg`, `--primary`, `--rim-*`...). Todos escuros. As cores são `@property` registradas, então a troca faz fade de 400ms. `ui/theme.js` aplica o agente salvo antes do primeiro paint.
- **Grok** é o 4º agente: `grok agent stdio` pelo mesmo `acp.rs` (login: `grok login`). No Windows, `acp.rs` inicia as CLIs via `cmd /C` (shims `.cmd` do npm); o `claude.rs` mata a árvore com `taskkill /T` no lugar do process group do Unix.
- Ícones gerados do SVG do logo CD (`icons/icon.ico`, `icon.icns`, PNGs); o build para Windows funciona. Se o caminho do repo for longo, use `CARGO_TARGET_DIR` curto (o link.exe falha acima de 260 caracteres).
- Seletor de modelo e uso do plano no campo de mensagem.
  - Claude: aliases do `--model` (Padrão, Opus, Sonnet, Haiku). Trocar de modelo reinicia o processo com `--resume`. O nome real ("Sonnet 5.5") vem do evento `init`.
  - Gemini e Codex: a lista vem dos `config_options` (categoria `Model`) da sessão ACP e só aparece depois da primeira mensagem.
  - A escolha fica no `localStorage` (`facet.model.<agente>`).
  - A vial mostra as janelas de 5h e 7d do `rate_limit_event` do Claude, e "—" até a primeira resposta. O Gemini e o Codex ainda mostram "—".
- Cada evento `chat` leva o `conv` da conversa, e a interface ignora eventos de conversas antigas. O markdown do agente passa pelo DOMPurify, que bloqueia form, input, img, id, class e style, e a CSP tem `form-action 'none'`.
- CLIs instaladas com `npm i -g`: `@google/gemini-cli`, `@openai/codex`, `@agentclientprotocol/codex-acp` e `@agentclientprotocol/claude-agent-acp` (este não é usado; o Claude roda headless). O Gemini e o Codex ainda não têm login nesta máquina.
- Refatoração visual (2026-11-28), a partir de uma auditoria visual (doc removido; o que importava está aqui e no `DESIGN.md`):
  - `ui/glyphs.js`: campo de caracteres no fundo, no lugar da aura. Escrito do zero; o do prism é GPL. Fica só dentro do `.main` (a sidebar fica limpa) e na tela inicial: com `.main.chatting` ele some com fade de 400ms e para de desenhar. Ondas ao clicar no fundo; pausa sem foco; estático em reduced-motion.
  - `ui/mascot.js`: um mascote próprio por agente (Claude, Gemini, Codex, Grok), física baseada no tempo, inércia ao soltar, achatamento ao pousar e fade na troca.
  - Saudação serifada, sem a estrela (era o logo do Gemini). Menus com saída, vidro mais transparente, FLIP do campo de mensagem ao enviar a primeira mensagem, streaming sem refazer todo o HTML, acessibilidade (`role="log"`, setas no seletor de agente).
- **Fase 5 feita** (2026-11-28): histórico de conversas.
  - `src/store.rs`: SQLite (`rusqlite` com `bundled`, a única dependência nova) em `<app_data_dir>/facet.db`, WAL, uma conexão atrás de um `Mutex` no estado do Tauri. Migrações por `PRAGMA user_version` (lista `MIGRATIONS`; só acrescentar no fim). Tabelas `conversations` (id, agent, model, title, agent_session, datas em ms) e `messages` (role `user|agent|error`). Comandos `conv_list(query)` (busca por LIKE no título e em qualquer mensagem), `conv_get`, `conv_rename`, `conv_delete`, mais `conv_open` em `chat.rs`. O evento `conversations` (sem payload) avisa a sidebar para recarregar.
  - Quem grava é o Rust, não a interface: `send` cria a conversa na primeira mensagem (título = primeira mensagem, até 60 caracteres, cortado em palavra) e salva a mensagem do usuário na hora. O `Out` junta os `delta`s e grava a resposta no `done` (no cancelamento fica o texto parcial), e o erro entra como `error`. Trocar de conversa no meio da resposta também salva o parcial (`Drop` da sessão). `send` devolve o id da conversa para a interface.
  - **Como a retomada funciona:** `conv_open` derruba a sessão viva e guarda o id da conversa; no próximo `send`, `start` lê o `agent_session` do banco. Claude: o `session_id` do stream-json vira `--resume <id>` no primeiro processo. Gemini, Codex e Grok (ACP): `session/load` com o id e o mesmo cwd (`<app_data_dir>/chat`); as notificações de replay que o agente manda durante o load são descartadas (a interface mostra o histórico do banco) e só depois do load o encaminhamento começa. Se o load falha (sessão apagada) ou o agente não anuncia `loadSession`, abre `session/new` e o chat mostra o aviso (evento `notice`, linha apagada na conversa, não vai para o histórico).
  - Interface: lista agrupada (Hoje, Ontem, Últimos 7 dias, Mais antigas) com o logo do agente, renomear inline (Enter salva, Esc cancela; F2), apagar com confirmação inline (Delete), menu de contexto, busca em títulos e mensagens (botão ou Ctrl+K, debounce de 150ms). Abrir uma conversa troca o agente e o modelo do seletor e mostra as mensagens sem o FLIP. O título da janela mostra a conversa aberta.
- **Chat enxuto e uso em tokens** (2026-11-29):
  - `claude.rs`: `chat_args()` roda o `claude` sem a config global do usuário (`--strict-mcp-config --setting-sources project --disable-slash-commands --tools "" --system-prompt <CHAT_PROMPT>`). Medido: ~61,5 mil tokens por turno no padrão contra ~1,9 mil assim; o respawn com `--resume` regrava ~19 tokens. Todo start passa por `spawn()`, então modelo, morte e `conv_open` herdam as flags. `--exclude-dynamic-system-prompt-sections` é ignorado com `--system-prompt`, por isso não entrou. O binário vem de `agents::resolve` (via `acp::argv`).
  - ACP: Gemini sobe com `--extensions none --allowed-mcp-server-names facet-none` (nome vazio faz a CLI recusar). Codex: `Spec.env` monta `CODEX_CONFIG` com `mcp_servers.<nome>.enabled=false` para cada nome de `codex mcp list --json` (`mcp_servers = {}` não remove nada: o override faz merge). Grok sem opções.
  - Uso: o `result` do Claude vira `ChatEvent::Done { usage }`, salvo em `messages` (migração 2, colunas nulas) e somado em `conv_get.totals`. A interface mostra uma linha discreta sob cada resposta e o total na barra de título. O ACP não informa tokens por turno (só `UsageUpdate` de contexto), então fica sem linha.
  - Configurações → Interface: "Resumir conversas longas automaticamente" (`facet.autocompact`, vira `--autocompact auto`; desligado omite a flag e reinicia o processo). Os modelos do Claude têm janela de 1M e o `auto` resume perto disso, igual ao terminal. Um limite de 200 mil (`--autocompact 200000`, e `model_auto_compact_token_limit` no Codex) foi testado e funciona, mas o usuário preferiu o comportamento do terminal e uma nota sobre o custo de cada modelo.
- **Fase 6 (uso dos planos) feita:** `src/usage.rs` lê só arquivos locais, nunca token. Fontes reais: Claude (`rate_limit_event` ao vivo) e Codex (último `token_count` com `rate_limits` em `~/.codex/sessions/**/rollout-*.jsonl`; janela já renovada é descartada). Gemini não tem arquivo de uso; `grok usage` exige login e o serviço em segundo plano do Grok, e o formato do `--json` não está documentado (ver de novo com login). Cursor não tem comando nem arquivo de uso local (só o painel web). Esses três ficam em "—". OpenCode não tem limite de plano: `opencode stats --days 7 --pure` dá tokens e custo da semana (`PlanUsage.spend`), mostrados na vial e no card de uso. A vial e o card "Cota" da tela inicial usam essas fontes; o card "Atividade" (mapa de calor) vem de `store::activity` (mensagens do usuário por dia local). Tokens não aparecem porque a tabela `messages` não tem colunas de token. Interruptor em Configurações (`facet.homeCards`).
- **Modo Código + fase 4** (2026-11-29): cada conversa é "Chat" (padrão, enxuto, como antes) ou "Código", fixo depois da primeira mensagem.
  - `src/code.rs`: seletor nativo de pasta (`tauri-plugin-dialog` com a feature `xdg-portal`: no Linux o seletor vem do portal do sistema, que no GNOME é o do Arquivos; chamado só pelo Rust, não precisa de permissão no capability), worktree via `git` (`<repo>/../<repo>-facet-<id>` num branch `facet/<id>`; remover recusa se estiver suja; o branch fica) e o `Permissions`, o mapa id para `oneshot` das perguntas abertas. Migração 3 do `store.rs`: `mode`, `project_dir`, `worktree_dir`, `worktree_branch`.
  - Em Código o agente roda na pasta, sem os flags enxutos (MCPs, extensões e plugins do usuário valem). Claude: `--permission-prompt-tool stdio`; o CLI manda `control_request` `can_use_tool` e espera `control_response` (`allow` com `updatedInput`, `allow_always` devolve as `permission_suggestions` como `updatedPermissions`, ou `deny`). ACP: `request_permission` vira o evento `permission` e a resposta é o `option_id` escolhido; sem resposta (parar, sair da conversa) vira `Cancelled`. O Facet não anuncia `fs`/`terminal` no ACP: os agentes editam com as próprias ferramentas.
  - Eventos `tool` (linhas "Lendo...", "Rodando...") e `permission` (cartão com diff) só existem em Código e não vão para o histórico. UI em `ui/code.js` e `ui/code.css`. Enter permite e Esc nega a pergunta mais antiga quando o foco não é de digitação.
- **2026-11-30:**
  - Idioma: a interface é em inglês por padrão, com português do Brasil em Configurações → Interface → Idioma (`facet.lang`, recarrega a janela). `ui/i18n.js` carrega antes dos outros scripts e define `t` (mesmo formato do better-intl, `{ en, pt }` por feature; entrada com `{var}` vira função), `LOCALE_TAG` para datas e números, e troca o texto do HTML (escrito em inglês) pelo `MARKUP_PT`. String nova: entrada em `MESSAGES` e `t.grupo.chave`. O better-intl não serve aqui: gera o código no build e depende de Next.js e React. Mensagens que vêm do Rust ficam em inglês.
  - Agentes novos pelo `acp.rs` (`acp::spec(id)`): Cursor (`cursor-agent acp`; o `agent` curto colide com o `~/.grok/bin/agent`) e OpenCode (`opencode acp`). Os dois contam como logados quando instalados. Devin, Droid, Pi e Oh My Pi ficaram de fora por escolha do usuário.
  - Home: saudação, mapa de calor grande com a coluna estreita de uso (botão de expandir, `facet.quotaWide`) e o campo de mensagem embaixo, no mesmo lugar do chat.
  - Esforço: popover com o nível em destaque, o modelo embaixo (abre o menu de modelos) e botão de voltar ao padrão. O `max` do Claude se chama **Ultracode**: roxo, com animação de entrada só quando o usuário escolhe.
  - `glyphs.js` redesenha só as células que mudaram e o brilho fica numa camada pequena: de ~140% para ~35% de CPU parado (medido no Xvfb, render por software).
  - CI (`ci.yml`) e release (`release.yml`: rascunho, build Windows/Linux/macOS, publica quando Windows e Linux sobem). `bundle.active` agora é `true`. Falta o usuário: tornar o repo público, gerar a chave e gravar os secrets (veja `docs/RELEASE.md`).
  - README em inglês (`README.md`) e em português (`README.pt-BR.md`).
- **Split view** (2026-11-30): até 4 conversas lado a lado, divisão livre (árvore binária de splits, divisórias arrastáveis e por setas).
  - Cada painel extra é um iframe `index.html?pane=N` (`ui/pane.js`): o mesmo app, sem sidebar, fundo de caracteres e mascote, com estado e tema de agente próprios. O painel pega emprestado o `__TAURI__` da página principal (o Tauri só injeta a ponte no frame de cima) e desliga os próprios listeners ao fechar. A página principal é o painel 0 e não fecha.
  - `ui/split.js`: os painéis ficam em `position: absolute` calculado da árvore, porque mover um iframe no DOM recarrega ele. Arrastar uma conversa da sidebar mostra a área de soltar (bordas dividem, meio abre ali); clicar numa conversa abre no painel em foco, ou foca o painel que já a mostra. Atalhos: Ctrl+\ (direita), Ctrl+Shift+\ (abaixo), Ctrl+W fecha.
  - Rust: `send` e `cancel` recebem o `id` da conversa; o `history` global (uma conversa na tela) e o comando `reset` saíram. O `conv` de cada painel começa em `N * 1e6` para os eventos não se misturarem.
- **2026-11-30 (tarde):**
  - Importar conversas (`src/import.rs`, Configurações → Importar conversas): Claude Code (`~/.claude/projects/*/*.jsonl`) e Codex (`~/.codex/sessions/**/rollout-*.jsonl`). A lista lê só o começo de cada arquivo; cada sessão vira conversa em modo Código na pasta original, com `agent_session` = id da sessão (retoma com `--resume`/`session/load`). Ficam de fora subagentes, as sessões do próprio Facet (pasta `.../chat`) e as já importadas. Mensagens: só o texto digitado (partes que começam com `<` ou `# AGENTS.md` saem) e o texto das respostas; as chamadas de ferramenta não entram. Codex `session/load` de sessão de fora do Facet não foi testado.
  - Código enxuto roda com `--disable-slash-commands`: as skills de `~/.claude/skills` iam no prompt de todo turno (3,3 mil tokens) e a `using-superpowers` era chamada num "oi". Chat ~1,5 mil tokens por "oi"; Código ~20–27 mil é o piso do Claude Code.
  - Contas: o evento `usage` leva a conta da conversa e a barrinha só aceita a da conta escolhida. Configurações avisa quando duas contas têm o mesmo login (mesmo e-mail no `claude auth status`), com "Entrar de novo".
  - Terminais em abas por conversa (`ui/term.js`, chave `conversa#n`).
  - macOS: release obrigatório para Apple Silicon e Intel, assinatura ad-hoc (`bundle.macOS.signingIdentity: "-"`), CI também no macOS, e `login_path()` no `main.rs` lê o PATH do shell de login (Finder não passa o PATH).
- **2026-11-30 (noite):**
  - Pensamento: `claude` sobe com `--thinking-display summarized` (flag oculta, fora do `--help` na 2.1.332; sem ela o `thinking_delta` chega vazio). Evento `thinking` (Claude e `AgentThoughtChunk` do ACP), mostrado ao vivo num `<details>` que fecha em "Pensou por Ns" quando o texto começa. Não vai para o histórico. `ui/think.js` também tem o spinner do Claude Code (glifos `·✢✳✶✻✽`, um verbo por turno de `ui/verbs.js`, gerado do claudionário) e o anel de contexto.
  - Contexto: evento `context` (`used`/`size`). Claude: última `iterations` do `result` + `modelUsage.*.contextWindow`; ACP: `UsageUpdate`. Só em memória (`ctxById`).
  - Fila: botão "Enviar agora" e Ctrl+Enter interrompem o turno e mandam a fila.
  - Skills: `/nome` em qualquer ponto carrega a skill no envio (`namedSkills`). O nome solto não carrega: palavras comuns ("review", "loop") colavam a skill inteira no contexto.
  - Modo automático (Configurações, `facet.autoMode`, ligado por padrão): Claude em Código roda com `--permission-mode auto`.
  - Sidebar agrupa conversas de Código por `project_dir` (recolhível, `facet.projectsFolded`). F11 alterna tela cheia. "Usar em todos os chats abertos" troca a conta em todos os painéis (`BroadcastChannel`). `xhigh` aparece com o nome do Claude Code.
- **Custo de tokens (2026-11-30, medido):** Código enxuto custou US$ 0,08 contra US$ 0,20 do terminal (Sonnet, mesma tarefa, cache quente); modo automático e `--thinking-display` não mudam o custo. Codex via `codex-acp` = `codex exec` (+1,5%). O que gastava a mais estava fora do processo: skill pelo nome solto, `/usage` mandado ao Grok como prompt (removido; nunca foi verificado como comando local) e o contador da tela, que somava a releitura do cache (agora mostra só tokens novos, a releitura vai à parte).
- **Economia de tokens (2026-12-01):**
  - Estudo do binário do `claude` 2.1.333 (módulos JS da seção `.bun`, schema de settings com as descrições oficiais, `--debug-file` com a origem de cada request). No `-p` enxuto não há chamada de fundo: o debug só mostra `source=sdk`, e o classificador do modo auto aprova comando de leitura sem chamar a API. O custo é contexto relido × chamadas, modelo, saída e o TTL de 1h do cache (escrita 2x, padrão para assinatura).
  - `scripts/bench-tokens.sh <config>...`: tarefas fixas numa worktree descartável, soma ponderada por preço e chamadas por origem. Gasta plano de verdade. Medido (Sonnet): instrução de agrupar chamadas, delegar busca ao Explore, `bashOutputMaxChars` 12k e desligar memória automática não baixaram o custo (dentro do ruído de ~10%), então não entraram. Mudança de custo só entra se o bench cair.
  - "Enxugar contexto" (`conv_lighten`): acima de 150k tokens o anel de contexto fica âmbar e clicável; o agente recomeça só com o texto da conversa (`seeded`), sem as saídas de ferramenta, e a tela fica igual. Compensa em sessão longa ou depois de pausa com o cache frio; logo depois, custa uma escrita do texto.
  - `conv_open` não apaga mais a marca de seed: depois de refazer ou enxugar, sair e voltar fazia o agente começar sem contexto.
  - Preferências do usuário (modelo, esforço, resumo automático) não são mudadas pelo Facet.
- **Próximo passo:**
  1. tornar o repo público, gerar a chave do updater e testar o primeiro release;
  2. fazer login no Gemini e no Grok e testar; testar Cursor e OpenCode de ponta a ponta;
  3. escrever o motor de mola (item 3 da análise).

## Armadilhas conhecidas

- No Linux o webview é o **WebKitGTK**, não o Chromium. `color-mix`, `backdrop-filter` e `mask-composite` funcionam na versão instalada (2.52), mas teste efeitos novos no app de verdade, não só no navegador.
- A CSP do `tauri.conf.json` é `default-src 'self'`: nada de `<style>` ou atributo `style="..."` no HTML, nem script inline. Estilo dinâmico só via `element.style` no JS.
- O `seg-thumb` só ganha transição depois da primeira posição (`.seg.ready`); sem isso ele desliza a partir de 0 ao abrir o app. A posição é medida depois de `document.fonts.ready`, senão a largura sai com a fonte de fallback.
- Para conferir o visual, capture a janela real no XWayland: `GDK_BACKEND=x11 env -u WAYLAND_DISPLAY target/release/facet`, depois `xwininfo -name Facet` e `import -window <id>`. Compare com as capturas do prism.
- A ponte JS↔Rust usa `app.withGlobalTauri: true` (`window.__TAURI__.core.invoke` e `window.__TAURI__.event.listen`), `capabilities/default.json` com `core:default` e `connect-src ipc: http://ipc.localhost` na CSP.
- Teste sem abrir janela na tela do usuário: rode o app num `Xvfb :99` (`DISPLAY=:99`) e capture com `import -display :99 -window root`. Use sempre `timeout` no `import`, porque ele trava se a janela sumir.
- Teste ponta a ponta sem mouse (não há `xdotool`): acrescente temporariamente no fim do `ui/app.js` um `document.fonts.ready.then(...)` que preencha `draft.value` e chame `send()`, gere o build release, restaure o arquivo e capture a janela. Rode com `XDG_DATA_HOME` numa pasta temporária para começar com o `localStorage` limpo. Se o app fechar com código 0, alguém fechou a janela: não é crash.
- Os agentes rodam na pasta `<app_data_dir>/chat`, e não onde o app foi aberto. Assim a conversa não pega arquivos nem instruções de projeto nenhum.
- A saída do `claude -p` stream-json também traz `rate_limit_event`, com o uso de 5h e de 7 dias. Use isso na fase 6 (vial) antes de ir atrás do endpoint de OAuth.
- O primeiro `cargo build` do Tauri leva alguns minutos. Depois disso, mudanças só em `ui/` recompilam rápido, porque os arquivos são embutidos no binário.

## Convenções

- Responder em português do Brasil.
- Mensagens de commit em inglês, no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...), no imperativo e curtas.
- KISS e YAGNI: a menor solução correta. Não adicionar dependência antes da fase que precisa dela.
- Comentários explicam o porquê, não o que o código faz.
- **Toda mudança que vai para os usuários sobe a versão** (`Cargo.toml` e `tauri.conf.json`, mesmo número; patch para correção, minor para recurso) no próprio PR. Depois do merge, a tag `vX.Y.Z` dispara o `release.yml`, e o auto update entrega a versão nova: ninguém precisa baixar o instalador de novo. Sem versão nova, o updater não vê nada.
- Antes de dar uma tarefa por concluída:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

E abra o app (`cargo run`) para conferir a interface: o compilador não valida HTML, CSS nem JS.
