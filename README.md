# Facet

Cliente desktop em Rust (Tauri) para conversar com Claude, Codex e Gemini numa interface só, no lugar do Claude desktop. O visual segue o [obsidian-prism](https://github.com/RMvdesi/obsidian-prism).

O Facet não chama as APIs dos modelos. Ele roda as CLIs oficiais (`claude`, `codex`, `gemini`) e conversa com elas pelo ACP (Agent Client Protocol). Assim cada agente usa o plano pago do próprio usuário, do jeito que os termos de cada empresa permitem. O motivo está em [docs/PLANO.md](docs/PLANO.md).

Projeto pessoal e privado.

![As 4 paletas: Obsidian e Warm em cima, Crystal e Alabaster embaixo](docs/preview.png)

## Estado

Fase 0 (as fases vão de 0 a 7): shell da interface. Tem a sidebar com "Nova conversa", a lista de conversas e o botão "Aparência", que abre o seletor das 4 paletas do prism (Obsidian, Warm, Crystal, Alabaster). A tela inicial tem saudação, brilho radial ao fundo e o campo de mensagem com o seletor de agente. O envio ainda está desligado; a conexão com os agentes chega na fase 1.

O plano completo, a restrição dos termos de uso, as fases e a pesquisa sobre uso dos planos estão em [docs/PLANO.md](docs/PLANO.md). O estudo do visual e das animações do prism, com o que falta no Facet, está em [docs/ANALISE-PRISM.md](docs/ANALISE-PRISM.md).

## Rodar

No Linux, o Tauri precisa do WebKitGTK e das bibliotecas dele (`webkit2gtk-4.1`, `libsoup-3.0`, `gtk+-3.0`, `librsvg`). Confira a lista atual na documentação do Tauri 2. O primeiro build leva alguns minutos.

```bash
cargo run
```

Antes de commitar:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

## Licenças

A fonte Inter em `ui/fonts/` é OFL 1.1 e vai embutida no binário. Se o binário for distribuído, o arquivo `Inter-LICENSE.txt` precisa ir junto.


As cores, o vidro, as sombras, o gradiente da borda e as curvas de animação em `ui/style.css` vêm do `style.css` do obsidian-prism, que é GPL-3.0. Os valores foram reaproveitados; o HTML, as regras de CSS e o JS são do Facet. Se este repo um dia for publicado com código do prism (JS, CSS, shaders, sprites), ele inteiro precisa ser GPL-3.0.
