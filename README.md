# Facet

Cliente desktop nativo em Rust (egui) para conversar com Claude, Codex e Gemini numa interface só, no lugar do Claude desktop. O visual segue o [obsidian-prism](https://github.com/RMvdesi/obsidian-prism).

O Facet não chama as APIs dos modelos. Ele roda as CLIs oficiais (`claude`, `codex`, `gemini`) e conversa com elas pelo ACP (Agent Client Protocol). Assim cada agente usa o plano pago do próprio usuário, do jeito que os termos de cada empresa permitem. O motivo está em [docs/PLANO.md](docs/PLANO.md).

Projeto pessoal e privado.

![As 4 paletas: Obsidian e Warm em cima, Crystal e Alabaster embaixo](docs/preview.png)

## Estado

Fase 0 (as fases vão de 0 a 7): shell da interface. Tem a sidebar com "Nova conversa", a lista de conversas e o botão "Aparência", que abre o seletor das 4 paletas do prism (Obsidian, Warm, Crystal, Alabaster). A tela inicial tem saudação, brilho radial ao fundo e o campo de mensagem com o seletor de agente. O envio ainda está desligado; a conexão com os agentes chega na fase 1.

O plano completo, a restrição dos termos de uso, as fases e a pesquisa sobre uso dos planos estão em [docs/PLANO.md](docs/PLANO.md).

## Rodar

No Linux, o build precisa das bibliotecas de sistema para janela e OpenGL (xkbcommon, wayland, x11, GL).

```bash
cargo run
```

Antes de commitar:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

## Licenças

A fonte Inter em `assets/fonts/` é OFL 1.1 e vai embutida no binário. Se o binário for distribuído, o arquivo `Inter-LICENSE.txt` precisa ir junto.


As cores e os raios em `src/look.rs` vêm do `style.css` do obsidian-prism, que é GPL-3.0. Só os valores foram reaproveitados, sem copiar código. Se este repo um dia for publicado com código do prism (JS, CSS, shaders, sprites), ele inteiro precisa ser GPL-3.0.
