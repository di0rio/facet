# Facet

Cliente desktop (Tauri 2) que substitui o Claude desktop: na mesma interface o usuário conversa com Claude, Codex, Gemini, Grok, Cursor e OpenCode, cada um no próprio plano pago. O foco é o **chat**; uso dos planos é secundário. Licença MIT.

- Plano, fases e fontes: [docs/PLANO.md](docs/PLANO.md). Leia antes de implementar uma fase.
- O que já foi feito, com medições: [docs/HISTORICO.md](docs/HISTORICO.md). Consulte quando precisar do porquê de algo.
- Visual: superfícies sólidas, fonte Geist, sem vidro nem borda brilhante (redesign de dez/2026, saiu do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism)); o tom por agente e os pets ficam. **Tela ou componente novo: siga o [DESIGN.md](DESIGN.md)** (tokens, peças prontas, estados, passo a passo); decisão nova de visual entra no [docs/DESIGN-LOG.md](docs/DESIGN-LOG.md).

Este arquivo entra no prompt de **toda** chamada do agente: mantenha curto. Histórico vai para `docs/HISTORICO.md`, não aqui.

## Decisões (não reabrir sem motivo novo)

- **Nunca chamar a API dos modelos com o token do plano** (termos da Anthropic desde fev/2026). O app roda as **CLIs oficiais** como processos filhos: Claude headless (`claude -p`, stream-json); os outros por **ACP** (crate `agent-client-protocol`).
- Por isso Projects, Artifacts, conectores, memória na nuvem e voz do claude.ai ficam de fora.
- **Backend em Rust, interface em React + TypeScript em `web/`**: Vite (Bun como gerenciador), Base UI, Tailwind sem Preflight, Zustand, Biome. Build em `dist/` (`build.frontendDist`). Saiu do HTML puro para os painéis virarem componentes (bots e mobile reaproveitam); saiu do egui porque não fazia os efeitos do prism.
- Estado do chat fora do React (`web/src/state/chats.ts`): `listen("chat")` alimenta um store por conversa (`conv`), aplicado uma vez por frame; componente assina só a fatia dele. Painéis do split são componentes no mesmo documento, não iframes.
- Cor de cada agente é a oficial da empresa (`tokens.css`, fontes no `DESIGN.md`); os fundos são neutros, sem tom do agente. Código do prism no repo tornaria tudo GPL-3.0.
- **Nunca exibir dado inventado**: sem dado, estado vazio ou "—".
- Preferências do usuário (modelo, esforço, resumo automático) não são mudadas pelo Facet.
- Fora de propósito (IA ligada por padrão em commit e CI, app de celular, IDE completa, agentes residentes, animação contínua): [docs/LACUNAS.md](docs/LACUNAS.md).
- Mudança de custo de tokens só entra se `scripts/bench-tokens.sh` mostrar queda (ruído ~10%).

## Mapa do código

- `src/chat.rs`: comandos `send`/`cancel`, sessões por conversa (até 4 processos vivos), evento `chat` com `conv` e `id`. Quem grava o histórico é o Rust (`Out`), não a interface.
- `src/claude.rs`: processo `claude` vivo entre turnos; parar = `control_request` interrupt; morreu = `--resume`; refazer/editar/"Voltar até aqui" com menos de 55 min retomam no ponto (`--resume-session-at`), e "Enxugar" com cache quente roda `/compact` num processo à parte. Chat roda enxuto (`chat_args`); Código, com `lean.rs`. Remote Control: `set_remote` e `idle_line` (turno vindo do claude.ai, lido no jsonl da sessão).
- `src/acp.rs`: agentes ACP (`acp::spec(id)`), `session/load` para retomar.
- `src/store.rs`: SQLite, migrações por `PRAGMA user_version` (só acrescentar no fim de `MIGRATIONS`).
- `src/code.rs`, `snapshot.rs`, `workspace.rs`: modo Código (pasta, worktree, permissões, "Voltar até aqui").
- `web/src/components/Rail.tsx`, `Sidebar.tsx`, `Fold.tsx`, `Plans.tsx`: trilho de projetos (`ui.scope` = projeto que a lista mostra, `null` = tudo), conversas penduradas na branch da pasta onde trabalham, uso dos planos no pé. `dock/ViewTabs.tsx`: abas da folha (ao lado do chat ou por cima dele, `ui.dockWide`). `state/git.ts`: branch e mudanças lidas uma vez por pasta; `state/project.ts`: abrir pasta e "Nova conversa" no projeto.
- `src/forge.rs`: push, pull request e CI pela aba Mudanças (`Ship.tsx`), com o `git` e o `gh` do usuário; não gasta token.
- `web/src/state/bots.ts`, `lib/bots.ts`, `components/bots/`: bots agendados (`BotList` na sidebar, `BotBar` sobre a conversa, `BotPanel` à direita, `BotHero` em "Novo bot"; criar é enviar a primeira mensagem, `bornBot`; o horário é lido do texto por `lib/when.ts`). A agenda vive na interface e usa o mesmo `send` do chat; mínimo de 1 h, só com o app aberto.
- `web/src/state/team.ts`, `lib/team.ts`, `components/team/`: times. O líder devolve um plano (bloco ```team), o usuário edita e aprova, e cada tarefa é uma conversa normal (worktree própria com pasta git) num painel fora do split (`addPane`). Membro pode ser um agente personalizado do Claude (`Task.role`): `src/roles.rs` lista, grava e apaga os do usuário (`~/.claude/agents`) e os do projeto, e a definição fica gravada na conversa (`claude --agent`). `lib/morph.ts` é a passagem chat ↔ quadro em pixels.
- `composer/PermMenu.tsx`: modos de permissão do Claude em Código; Planejar é por conversa (`pane.planning`, guardado em `facet.planChats`), os outros são a preferência das Configurações.
- `src/lean.rs`, `rtk.rs`, `skills.rs`: economia de tokens (setup enxuto, saída de comando comprimida, skills só com `/nome`).
- `src/usage.rs`, `accounts.rs`, `import.rs`, `term.rs`, `setup.rs`, `tray.rs`: uso dos planos, contas extras, importação, terminal, script da worktree, bandeja (fechar sem sair; instância única).
- `web/src/state/` (lógica: `actions.ts` envia/abre/refaz, `chats.ts` eventos → itens, `panes.ts` painéis e split, `catalog.ts` modelos/contas/uso), `web/src/components/` (telas), `web/src/lib/api.ts` (única porta para o Rust), `web/src/lib/i18n.ts` (inglês padrão, pt-BR em `MESSAGES`; texto fixo via `m("...")` e `MARKUP_PT`). `mascot.ts` é canvas portado do JS antigo (`@ts-nocheck`, fora do Biome).

- `apps/site/`: landing page (Next.js 16, Tailwind, Motion, better-intl, Turborepo workspace). Hero sob a aurora (`Sky`), e cada seção é um recurso para mexer: `Pass` (arrastar a conversa), `Crew` (quadro do time), `Dots` (um ponto por token), `Day` (a frase do bot leva o céu à hora dela, com o `when.ts` do app) e `Faq` (o pato). Coluna, espaço e título das seções em `src/lib/layout.ts`. Traduções em `src/components/t.ts`; reaproveita código do app (`mascot.ts`, `sky.ts`, `when.ts`) via alias `@app/*`. `bun run site` sobe o dev.

## Próximo passo

1. Validar com conta de verdade, na ordem de [docs/LACUNAS.md](docs/LACUNAS.md) ("Validação que depende de login"): Claude, Codex, OpenCode e só então os que têm selo Beta.
2. Medir na nossa conta o efeito do `CLAUDE_CODE_ENTRYPOINT=facet` na janela de 5h.
3. Motor de mola (item 3 de `docs/ANALISE-PRISM.md`).

## Armadilhas conhecidas

- No Linux o webview é o **WebKitGTK**, não o Chromium. `color-mix`, `backdrop-filter` e `mask-composite` funcionam na versão instalada (2.52), mas teste efeitos novos no app de verdade, não só no navegador.
- Nada de `:has()` que possa casar dentro da conversa, da sidebar ou de um ancestral delas: no Chromium (Windows) cada quadro da resposta refaz o estilo de tudo. Use uma classe posta pelo React.
- O `Thread` só desenha o fim da conversa (`lib/tail.ts`): o que procura uma mensagem no DOM tem que pedir o resto antes, como a busca e o Ctrl+A.
- A CSP do `tauri.conf.json` é `default-src 'self'`: nada de `<style>` nem script inline. A prop `style` do React passa (vira `element.style`); `setAttribute("style")` não. Base UI roda dentro de `CSPProvider disableStyleElements`.
- Foco: menu, popover e tooltip novos saem do Base UI; modal é `<dialog>` com `showModal`; lista de sugestões ligada a um campo é combobox (`aria-activedescendant`, opções com `tabIndex={-1}`). Controle que some devolve o foco com `focusIfLost` (`web/src/lib/focus.ts`). Os fixes de foco de dez/2026 vieram de exceções a isso.
- O `seg-thumb` só ganha transição depois da primeira posição (`.seg.ready`, em `Seg.tsx`); sem isso ele desliza a partir de 0 ao abrir o app. A posição é medida depois de `document.fonts.ready`, senão a largura sai com a fonte de fallback.
- Para conferir o visual, capture a janela real no XWayland: `GDK_BACKEND=x11 env -u WAYLAND_DISPLAY target/release/facet`, depois `xwininfo -name Facet` e `import -window <id>`. Compare com as capturas do prism.
- A ponte JS↔Rust é `@tauri-apps/api` (npm), sempre por `web/src/lib/api.ts`; `capabilities/default.json` com `core:default` e `connect-src ipc: http://ipc.localhost` na CSP.
- Teste sem abrir janela na tela do usuário: rode o app num `Xvfb :99` (`DISPLAY=:99`) e capture com `import -display :99 -window root`. Use sempre `timeout` no `import`, porque ele trava se a janela sumir.
- Teste ponta a ponta sem mouse (não há `xdotool`): acrescente temporariamente no fim do `web/src/main.tsx` um `document.fonts.ready.then(...)` que faça `setPane(0, { draft: "..." })` e chame `send(0)`, gere o build release, restaure o arquivo e capture a janela. Rode com `XDG_DATA_HOME` numa pasta temporária para começar com o `localStorage` limpo. Se o app fechar com código 0, alguém fechou a janela: não é crash.
- Os agentes rodam na pasta `<app_data_dir>/chat`, e não onde o app foi aberto. Assim a conversa não pega arquivos nem instruções de projeto nenhum.
- A saída do `claude -p` stream-json também traz `rate_limit_event`, com o uso de 5h e de 7 dias. Use isso na fase 6 (vial) antes de ir atrás do endpoint de OAuth.
- As fontes são cortadas por `scripts/subset-fonts.py` (app e landing), em núcleo pré-carregado + estendida via `unicode-range`. Letra nova, peso ou recurso OpenType novo na interface: rode o script de novo.
- xterm, highlight.js e Configurações vêm em chunks próprios (`loadTerminals`, `loadHighlight`, `loadSettings`). O terminal é canvas: as duas fontes mono têm que estar carregadas antes do primeiro desenho.
- O primeiro `cargo build` do Tauri leva alguns minutos. O binário embute `dist/` (não há `devUrl`, então `cargo run` funciona sem a CLI do Tauri): mude `web/`, rode `bun run build` (ou `bunx vite build --watch`) e depois o `cargo build`, que só reembute.

## Convenções

- Responder em português do Brasil.
- Mensagens de commit em inglês, no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...), no imperativo e curtas.
- KISS e YAGNI: a menor solução correta. Não adicionar dependência antes da fase que precisa dela.
- Interface: componentes reutilizáveis, estado fora do componente quando outro painel precisa dele (`state/`), Tailwind para estilo novo, sempre com prefixo `tw:` (`tw:flex`; sem prefixo ele gera regra para classes do prism como `ring`), com os tokens do prism em `@theme` (`web/src/styles/app.css`); o CSS herdado do prism fica fora das camadas e vence as utilities.
- Comentários explicam o porquê, não o que o código faz.
- **Toda mudança que vai para os usuários sobe a versão** (`Cargo.toml` e `tauri.conf.json`, mesmo número; patch para correção, minor para recurso) no próprio PR. **O merge já é o lançamento:** o `release.yml` vê a versão sem release na `main`, compila, cria a tag `vX.Y.Z` e publica, e o auto update entrega (não criar tag à mão; [docs/RELEASE.md](docs/RELEASE.md)). O que falta testar, teste antes do merge. Sem versão nova, o updater não vê nada.
- Antes de dar uma tarefa por concluída:

```bash
bun run check && bun run build && cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

E abra o app (build release) para conferir a interface: `tsc` e Biome não validam o visual.
