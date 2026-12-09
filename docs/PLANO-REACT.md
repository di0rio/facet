# Migração da interface para React: o que já foi feito e o que falta

Branch `feat/react-ui`, na worktree `.claude/worktrees/react-ui` (a partir do `9682209`). Versão 0.10.0.
A pasta `ui/` antiga saiu; a nova é `web/`, construída em `dist/`.

## Decisões (fechadas com o usuário)

- React 19 + TypeScript, Vite como bundler, Bun só como gerenciador e pra rodar scripts, Biome, Tailwind v4 sem Preflight e com prefixo `tw:`, Base UI e Zustand.
- Sem Next: o Tauri só carrega arquivos estáticos, e o App Router poria script inline (a CSP bloqueia).
- O estado de cada conversa fica fora do React (`web/src/state/chats.ts`): `listen("chat")` alimenta um store indexado por `conv`, que aplica os eventos uma vez por frame. Cada componente assina só a fatia dele.
- Os painéis do split são componentes no mesmo documento, não iframes. Cada painel tem seu próprio `data-agent`, `data-ultra` e dock.
- O markdown é renderizado por bloco, com cache (`web/src/lib/markdown.ts`): só o último bloco é refeito enquanto o texto chega. O lexer também é incremental (`web/src/lib/blocks.ts`): relê só do último bloco em diante e, numa lista, só o último item, usando os próprios itens do `marked`. A lista é desenhada item a item, então um item novo não refaz o layout dos outros.
- Primeiro igual, depois bonito: o CSS do prism foi copiado como está (`web/src/styles/`), e o Tailwind entra só em código novo.
- Não há `devUrl`: o binário sempre carrega o `dist/`, então `cargo run` e `cargo build` continuam funcionando sem a CLI do Tauri.

## Estado atual

- `bun run check` (Biome + tsc) e `bun run build` passam, e `cargo build --release` compila.
- A tela inicial roda no app de verdade (Xvfb) quase pixel a pixel igual à antiga: glifos, mascote, cards de atividade e cota, composer, seletor de agente e de modo, e o uso real do plano.
- Bugs achados e corrigidos no teste:
  - seletores do Zustand que devolviam array novo (erro #185 do React): use `useShallow` ou selecione a referência crua;
  - a classe `ring` do prism colidindo com a utility do Tailwind (por isso o prefixo `tw:`);
  - `devUrl` abrindo `localhost` num `cargo build` sem a feature `custom-protocol`.

## Main trazida (PRs #42–#45, versão 0.12.0)

A `main` foi mesclada aqui em 2026-12-09 e o que aqueles PRs mudaram na `ui/` antiga foi reescrito no React:

- Pet por painel: `createMascot()` em cada `Composer`, com `destroy()` ao fechar o painel; os sinais do mascote vão para o painel da conversa. O pet agora segue o agente (`setAgent(look)`), o que antes não era chamado no React.
- Roupas comemorativas e animações sorteadas (`lib/mascot.ts` veio igual à `main`), datas em `lib/seasons.ts` com teste (`bun test web`, também na CI), switch "Roupas comemorativas".
- Cursor: cache de modelos com `[...]` é refeito (`state/catalog.ts`). Card de permissão vira uma linha depois de respondido.
- Links: http/https/mailto abrem no navegador (`lib/links.ts`, clique e clique do meio), URL em aviso vira link, URLs no terminal clicáveis. Lightbox como `<dialog>` (Esc com ele aberto não para a resposta). Imagem com `type` vazio (Linux), `accept` no seletor e drop por `items`. Botão "Ir para o fim" (o `Thread` avisa o `Composer` pelo sinal `awayFromEnd`). Ctrl+clique na sidebar abre num painel novo. "Copiar caminho do projeto".

Testado no app real só a tela inicial e o split com um pet por painel; o resto entra no checklist abaixo.

## O que falta (por prioridade)

### 1. Testar de ponta a ponta no app real

Já rodou no app: stream, parar, fila, editar e refazer; histórico com conversa em segundo plano; modo Código (cartão de permissão e diff); terminal no dock e no split; configurações, Ctrl+K, menu do título e apagar conversa; pt-BR, lightbox, "Ir para o fim" e o menu de contexto pelo teclado. O que esses testes acharam (quebra de linha, dock esmagando o chat, Enter com IME) já foi corrigido.

Como testar: `bun run build && cargo build --release`, depois rodar num Xvfb próprio:

```
Xvfb :91 -screen 0 1400x900x24 &
DISPLAY=:91 GDK_BACKEND=x11 XDG_DATA_HOME=<tmp> env -u WAYLAND_DISPLAY timeout 40 target/release/facet
```

e capturar com `timeout 10 import -display :91 -window root shot.png`. Para comparar com a versão antiga, use o binário da branch principal com o mesmo `XDG_DATA_HOME` limpo.

Para ver erros de JS: cole temporariamente no fim de `web/public/theme.js` um `addEventListener("error", ...)` que escreva a mensagem e o stack num `<pre>` fixo na tela, e gere com `bunx vite build --minify false`. Lembre de tirar depois.

Checklist de paridade:

- [x] Enviar mensagem e ver o stream: deltas, raciocínio ("Pensou por Xs"), spinner com verbo e tempo, uso por turno e total na barra de título.
- [x] Parar (Esc / botão), fila (digitar com o agente ocupado, seta pra cima edita, "Enviar agora", Ctrl+Enter).
- [x] Editar e refazer. "Voltar até aqui" (com e sem modo Código) ainda não.
- [x] Abrir conversa do histórico. Trocar de conversa com outra rodando em segundo plano e voltar: o stream continua e o ponto na sidebar vai de "rodando" para "não lida".
- [ ] Modo Código:
  - [ ] escolher pasta e worktree, script de setup;
  - [ ] linhas de ferramenta (pílulas, tempo, imagem lida);
  - [x] cartão de permissão (Enter/Esc, diff);
  - [ ] subagentes e a pílula de subagentes rodando;
  - [ ] `@arquivo` e `/skill` no composer.
- [x] Dock: terminal (abas, Ctrl+`, "Abrir de novo"). Árvore de arquivos, diff das mudanças e o rekey da conversa nova ainda não.
- [ ] Split:
  - [ ] Ctrl+T, Ctrl+\ e Ctrl+Shift+\, Ctrl+W;
  - [ ] arrastar divisor;
  - [ ] arrastar conversa da sidebar pra borda ou pro meio;
  - [ ] restaurar o layout ao reabrir;
  - [ ] anel de foco;
  - [ ] cabeçalho dos painéis.
- [x] Sidebar: busca (Ctrl+K), apagar (Delete + confirmação) e menu de contexto pelo teclado. Falta confirmar o nome ao renomear, os grupos por projeto e redimensionar.
- [x] Menu "…" do título abre. Falta exportar, Remote Control e continuar com outro agente.
- [ ] Settings:
  - [ ] login dos agentes, contas extras;
  - [ ] importação;
  - [ ] todos os switches (Base UI Switch) e selects (Base UI Select), incluindo idioma (recarrega) e pet;
  - [ ] lean MCPs, rtk;
  - [ ] atualização.
- [ ] Modelo e esforço: menus, Ultracode (borda roxa por painel), aviso de troca de modelo, conta por painel e "usar em todos".
- [x] Lightbox. Falta colar imagem (inclusive `clipboard_image` no WebKitGTK) e arrastar arquivo.
- [ ] Atalhos: Ctrl+N, Ctrl+B, Ctrl+, , Ctrl+1–6, Ctrl+Shift+C, zoom (Ctrl +/-/0), F11.
- [ ] Notificação ao terminar com a janela fora de foco.
- [x] pt-BR: trocar o idioma e conferir textos (o texto fixo usa `m("...")` + `MARKUP_PT`).
- [ ] Verificar se o Base UI ou o xterm geram `<style>` bloqueado pela CSP (olhar o console com o truque acima).

### 2. Diferenças de comportamento conhecidas (decidir se ficam)

- O menu de contexto da conversa abre pela tecla Menu e por Shift+F10: o Base UI só escuta o ponteiro, então a linha dispara um `contextmenu` no canto dela.
- A conversa "ativa" na sidebar agora é a do painel focado (antes era sempre a do painel 0).
- O dock agora é por painel, dentro da caixa dele. Antes, o do painel 0 ocupava a altura toda à direita.
- O `aria-expanded` do textarea saiu (era ARIA inválido). Se quiser de volta, faça um combobox de verdade.
- O menu de modelo reconstrói os itens na hora, mesmo durante o fade de saída. O antigo esperava o fade terminar.
- Conversa em segundo plano: ao voltar, mostra os itens guardados no store (ferramentas inclusive) em vez de recarregar o histórico do disco. A entrada só é apagada quando a conversa fica parada fora de tela.

- Uma conversa que termina em segundo plano (sem painel) continua inteira na memória até ser reaberta ou o app fechar (`web/src/state/chats.ts`, só o `leave` chama `dropEntry`). Para uma pessoa com poucas conversas por sessão é aceitável; se pesar, guardar só o `unread` e recarregar os itens do histórico no `openConv`.

### 3. Limpeza

- [ ] `biome migrate`: o `linter.rules.recommended` do `biome.json` está marcado como obsoleto.
- [ ] `web/src/lib/glyphs.ts` e `web/src/lib/mascot.ts` estão com `@ts-nocheck` e fora do Biome (canvas portado como estava). Tipar quando mexer neles.
- [ ] `web/src/styles/base-ui.css` virou o lugar das regras novas (blocos de markdown, Base UI, `#root`, terminal). Renomear para `react.css` se crescer.
- [ ] O `useAgentStates` assina o store inteiro de agentes, o que é aceitável. Se pesar, troque por `useShallow`.
- [ ] `docs/HISTORICO.md`: falta a entrada da v0.10.0 (escrever depois do checklist, com as medições).
- [ ] `docs/PLANO.md` e `docs/ANALISE-PRISM.md` ainda citam `ui/`: atualizar os caminhos.

### 4. Medir (pedido antes do merge)

- [x] 3 painéis em stream no WebKitGTK (simulado no store, 40 caracteres por frame). Antes: parágrafos ~19 fps e lista de 400 itens ~21 fps, porque o lexer relia tudo a cada frame (~48 ms numa lista). Agora: 60 fps nos dois, pior frame 33 ms. O corte segue o lex completo do `marked` (teste a cada caractere do stream e fuzz com 80 mil streams aleatórios). Só o lexer incremental deixava a lista em 31 fps; o resto veio de desenhar a lista item a item. Um ritmo adaptativo (renderizar menos quando o bloco fica caro) foi testado e saiu: dava mais travadas.
- [ ] `<Activity mode="hidden">` não entrou: hoje todos os painéis ficam visíveis. Ele só faz sentido quando houver painel escondido (bots em segundo plano). O listener já está fora do React, então dá pra ligar sem perder evento.

### 5. CI e release (não testados)

- `ci.yml` faz `bun install --frozen-lockfile && bun run build` antes do cargo (o `generate_context` precisa do `dist/`) e `bun run check` no Linux.
- `release.yml` ganhou `oven-sh/setup-bun@v2` e `bun install`. O `tauri-action` roda o `beforeBuildCommand` (`bun run build`). **Incerto:** como o `tauri-action` acha a CLI agora que existe `package.json` sem `@tauri-apps/cli`. Se falhar, adicione `@tauri-apps/cli` nas devDependencies e um script `"tauri": "tauri"`.

## Mapa rápido

- `web/src/state/`:
  - `actions.ts`: enviar, abrir, refazer, contas, título;
  - `chats.ts`: eventos → itens da thread;
  - `panes.ts`: painéis e árvore do split;
  - `catalog.ts`: modelos, esforço, contas e uso;
  - `agents.ts`: login e status;
  - `ui.ts`: sidebar, lista, toast;
  - `signals.ts`: avisos pontuais entre a lógica e os componentes.
- `web/src/components/`: `App` → `TitleBar`, `Sidebar` e `Split` → `Pane` (`Main` com `Thread`, home e `Composer`, mais `Dock`), `settings/`, `Tooltip`, `Toast` e `Updater`.
- `web/src/lib/api.ts`: única porta pro Rust (é aqui que entra o shim de WebSocket do mobile).
