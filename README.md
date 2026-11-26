# usage-vial

App desktop nativo em Rust (egui) para ver, numa tela só, o uso e os limites das assinaturas de IA: Claude, ChatGPT/Codex, Google AI/Antigravity, GitHub Copilot e Cursor. O visual segue o [obsidian-prism](https://github.com/RMvdesi/obsidian-prism).

Projeto pessoal e privado.

## Estado

Fase 1 de 7: janela com sidebar, um card por serviço e vials ainda vazias, nas 4 paletas do prism (Obsidian, Warm, Crystal, Alabaster). Nenhum coletor busca dados ainda.

O plano completo, a pesquisa sobre as fontes de dados e os riscos estão em [docs/PLANO.md](docs/PLANO.md).

## Rodar

No Linux, o build precisa das bibliotecas de sistema para janela e OpenGL (xkbcommon, wayland, x11, GL).

```bash
cargo run
```

Antes de commitar:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```

## Licença do visual

As cores e os raios em `src/look.rs` vêm do `style.css` do obsidian-prism, que é GPL-3.0. Só os valores foram reaproveitados, sem copiar código. Se este repo um dia for publicado com código do prism (JS, CSS, shaders, sprites), ele inteiro precisa ser GPL-3.0.
