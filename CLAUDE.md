# Facet

Contexto para continuar o projeto em qualquer máquina sem precisar explicar tudo de novo.

## O que é e o que o usuário quer

Projeto pessoal e privado. Um **cliente desktop nativo em Rust que substitui o Claude desktop** no uso do dia a dia. Na mesma interface, o usuário conversa com Claude, Codex e Gemini, e cada agente usa o plano pago dele.

A ideia principal é o **chat**, não métricas. O uso e o limite de cada plano são um painel secundário (fase 6).

O visual deve ser **o mais próximo possível do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism)**: as 4 paletas, bordas finas, raios e a vial (barra de uso) no campo de mensagem.

O plano completo, as fases, a pesquisa e as fontes estão em [docs/PLANO.md](docs/PLANO.md). Leia esse arquivo antes de implementar qualquer fase.

## Decisões já tomadas (não reabrir sem motivo novo)

- **O Facet nunca chama as APIs dos modelos com o token do plano.** Desde fevereiro de 2026, os termos da Anthropic limitam o login dos planos Free/Pro/Max ao Claude Code e ao Claude.ai. Por isso o app roda as **CLIs oficiais** como processos filhos e conversa com elas pelo **ACP** (Agent Client Protocol, crate `agent-client-protocol`).
  - Gemini: ACP nativo.
  - Codex: adaptador `codex-acp`.
  - Claude: `claude` headless com `stream-json`, ou o adaptador `claude-agent-acp`. Na dúvida sobre os termos, usar o `claude` headless.
- Consequência aceita: o app usa o Claude Code, não o claude.ai. Projects, Artifacts, conectores, memória na nuvem e voz ficam de fora.
- **Rust nativo com egui/eframe (backend glow).** Tauri, Dioxus e qualquer UI em webview foram descartados porque o usuário quer nativo. Por isso também ficaram de fora Vite, Tailwind, Base UI e Biome.
- O tema segue o padrão do [deskline](https://github.com/luannzin/deskline): tokens como constantes num `look.rs`, `Visuals` aplicados globalmente, widgets próprios desenhados com o painter. O deskline não tem licença: estude o padrão, não copie código.
- As cores vêm do `style.css` do obsidian-prism (GPL-3.0). Só os valores foram reaproveitados. Se algum dia entrar código do prism (JS, CSS, shaders, sprites), o repo inteiro passa a ser GPL-3.0.
- **Nunca exibir dado inventado.** Sem agente conectado, a tela mostra o estado vazio; sem coletor, a vial mostra "—".
- O nome do app e do repo é **facet** (faceta de cristal, combinando com o prism; um app com várias faces).

## Estado atual

- Fase 0 concluída: shell da interface com o visual do prism (comparado com as capturas do repo do prism em `assets/screenshots/`). Fonte Inter embutida; sidebar com "Nova conversa", "Conversas" e "Aparência" (abre o seletor de paleta); tela inicial com saudação, aura radial (`look::paint_aura`) e campo de mensagem flutuante com seletor de agente em pílula. Ícones desenhados no painter em `src/icons.rs`. Enviar e anexar ficam desligados, com tooltip dizendo a fase.
- **Próximo passo: fase 1.** Chat básico com o Gemini:
  1. iniciar o `gemini` em modo ACP;
  2. criar uma sessão e enviar o prompt;
  3. mostrar a resposta em streaming, com markdown e blocos de código.

  O cliente ACP roda numa task `tokio` e manda eventos para a UI por um canal, sempre com `request_repaint`. Antes de implementar, confira na documentação atual o flag do Gemini CLI para o modo ACP e a API do crate `agent-client-protocol`.

## Armadilhas conhecidas

- No **egui 0.37** a API mudou:
  - a trait é `eframe::App::ui(&mut self, ui: &mut egui::Ui, frame)`, não `update`;
  - os painéis são `egui::Panel::left/bottom(id)` com `.exact_size(..)`, não `SidePanel`/`TopBottomPanel`;
  - os painéis recebem `.show(ui, ..)`.

  Quando a API não bater com o que você espera, leia o código-fonte em `~/.cargo/registry/src/`.
- `RichText::strong()` pega a cor do estado `widgets.active`, não de `override_text_color`. O `look.rs` já fixa essa cor no foreground da paleta.
- Nas paletas escuras do prism, `muted` é igual a `card`. Para trilhos e fundos dentro de um card, use o foreground com alpha baixo.
- egui não tem eixo de peso de fonte: cada peso da Inter é uma família separada (`look::medium()`, `look::semibold()`). A feature `default_fonts` continua ligada só como fallback para glifos que a Inter não tem.
- eframe limpa a janela com cinza-escuro por padrão. O `clear_color` do app usa o fundo da paleta; sem isso, bordas translúcidas entre painéis viram linhas pretas nas paletas claras.
- Para conferir o visual, capture a janela real (XWayland: `env -u WAYLAND_DISPLAY` + `xwininfo`/`import`) e compare com as capturas do prism.
- egui não tem blur de fundo (`backdrop-filter`). Os menus de vidro do prism vão precisar de shader.

## Convenções

- Responder em português do Brasil.
- Mensagens de commit em inglês, no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...), no imperativo e curtas.
- KISS e YAGNI: a menor solução correta. Não adicionar dependência antes da fase que precisa dela.
- Comentários explicam o porquê, não o que o código faz.
- Antes de dar uma tarefa por concluída:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```
