# Facet

Contexto para continuar o projeto em qualquer máquina sem precisar explicar tudo de novo.

## O que é e o que o usuário quer

Projeto pessoal e privado. Um **cliente desktop em Rust (Tauri) que substitui o Claude desktop** no uso do dia a dia. Na mesma interface, o usuário conversa com Claude, Codex e Gemini, e cada agente usa o plano pago dele.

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

- Fase 0 concluída, já em Tauri: `ui/index.html`, `ui/style.css`, `ui/app.js`. Fonte Inter em `ui/fonts/`. Sidebar com "Nova conversa", "Conversas" e "Aparência" (menu de vidro com as 4 paletas); tela inicial com saudação, aura radial que "respira" e campo de mensagem de vidro com a borda prismática do prism e o seletor de agente em pílula com mola. Paleta, agente e estado da sidebar ficam no `localStorage` (só preferência de tela). Enviar, anexar e buscar ficam desligados, com tooltip dizendo a fase. O `src/main.rs` só abre a janela.
- Os valores visuais vêm do `style.css` do prism e das capturas em `assets/screenshots/` do repo dele: paletas, `blur(16px) saturate(140%)`, sombras dos menus, gradiente da borda prismática (135°, azul/roxo/vermelho) e as curvas `cubic-bezier(.22,1,.36,1)` e `cubic-bezier(.34,1.4,.64,1)`.
- O prism foi estudado a fundo (workbench rodando, estilos medidos, código lido). O resultado está em [docs/ANALISE-PRISM.md](docs/ANALISE-PRISM.md): medidas exatas, animações, motor de mola, ripple, mascotes, e a tabela do que falta no Facet com a ordem sugerida.
- **Próximo passo:** seguir a "Ordem sugerida" da análise:
  1. alinhar as medidas e as curvas de transição (itens 1 e 2, só CSS);
  2. escrever o motor de mola (item 3);
  3. fazer o primeiro mascote (item 7).

  Depois vem a fase 1 do plano (chat com o Gemini via ACP): o cliente ACP roda numa task `tokio` e manda cada pedaço da resposta para o JS por evento do Tauri. Antes de implementar, confira na documentação atual o flag do Gemini CLI para o modo ACP e a API do crate `agent-client-protocol`.

## Armadilhas conhecidas

- No Linux o webview é o **WebKitGTK**, não o Chromium. `color-mix`, `backdrop-filter` e `mask-composite` funcionam na versão instalada (2.52), mas teste efeitos novos no app de verdade, não só no navegador.
- A CSP do `tauri.conf.json` é `default-src 'self'`: nada de `<style>` ou atributo `style="..."` no HTML, nem script inline. Estilo dinâmico só via `element.style` no JS.
- O `seg-thumb` só ganha transição depois da primeira posição (`.seg.ready`); sem isso ele desliza a partir de 0 ao abrir o app. A posição é medida depois de `document.fonts.ready`, senão a largura sai com a fonte de fallback.
- Para conferir o visual, capture a janela real no XWayland: `GDK_BACKEND=x11 env -u WAYLAND_DISPLAY target/release/facet`, depois `xwininfo -name Facet` e `import -window <id>`. Compare com as capturas do prism.
- **Antes de ligar o JS ao Rust (fase 1):** hoje não há ponte nenhuma. Vai ser preciso (confirme na documentação do Tauri 2):
  - `app.withGlobalTauri: true`, porque sem bundler o JS usa `window.__TAURI__`;
  - uma pasta `capabilities/` com as permissões de evento (`core:event:default`);
  - liberar o IPC na CSP (`connect-src ipc: http://ipc.localhost`).
- O app não tem build para Windows: o `tauri-build` pede `icons/icon.ico`, que não existe. Gere os ícones antes de tentar.
- O primeiro `cargo build` do Tauri leva alguns minutos. Depois disso, mudanças só em `ui/` recompilam rápido, porque os arquivos são embutidos no binário.

## Convenções

- Responder em português do Brasil.
- Mensagens de commit em inglês, no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...), no imperativo e curtas.
- KISS e YAGNI: a menor solução correta. Não adicionar dependência antes da fase que precisa dela.
- Comentários explicam o porquê, não o que o código faz.
- Antes de dar uma tarefa por concluída:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

E abra o app (`cargo run`) para conferir a interface: o compilador não valida HTML, CSS nem JS.
