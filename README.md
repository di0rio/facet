# Facet

Cliente desktop em Rust (Tauri) para conversar com Claude, Codex, Gemini e Grok numa interface só, no lugar do Claude desktop. O visual segue o [obsidian-prism](https://github.com/RMvdesi/obsidian-prism).

O Facet não chama as APIs dos modelos. Ele roda as CLIs oficiais (`claude`, `codex`, `gemini`, `grok`) e conversa com elas pelo ACP (Agent Client Protocol). Assim cada agente usa o plano pago do próprio usuário, do jeito que os termos de cada empresa permitem. O motivo está em [docs/PLANO.md](docs/PLANO.md).

Projeto pessoal e de código aberto (licença MIT, veja [LICENSE](LICENSE)). O Facet não é afiliado à Anthropic, à OpenAI, ao Google nem à xAI. Cada pessoa usa as próprias contas e segue os termos de cada serviço.

## Quanto ele economiza

Seu plano tem limite de uso por 5 horas e por semana, e todo token que vai para o modelo conta. O Facet manda só o que a conversa precisa. Medido com as CLIs oficiais:

| | Terminal (`claude`) | Orca | Facet |
|---|---|---|---|
| Chat, contexto fixo por turno (Opus) | ~61.500 | não medido | **~1.900** |
| Código, 1º turno (Haiku) | 166.832 | 178.505 | **118.221** |
| Código, 2º turno (Haiku) | 60.059 | 61.895 | **40.113** |

O método, os números do Codex e do Gemini e o motivo de cada diferença estão em [docs/COMPARATIVO.md](docs/COMPARATIVO.md).

![Prévia antiga, com as 4 paletas (substituídas pelo tema por agente)](docs/preview.png)

## Estado

Fase 0 (as fases vão de 0 a 7): shell da interface. Tem a sidebar com "Nova conversa", a lista de conversas e o logo "CD" do portfólio. O tema muda com o agente selecionado (Claude laranja, Gemini azul, Codex neutro, Grok preto e branco); não há mais seletor de paleta. A tela inicial tem saudação, brilho radial ao fundo e o campo de mensagem com o seletor de agente. O envio ainda está desligado; a conexão com os agentes chega na fase 1.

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

O código do Facet é MIT (veja [LICENSE](LICENSE)). As exceções estão abaixo.

A fonte Inter em `ui/fonts/` é OFL 1.1 e vai embutida no binário. Se o binário for distribuído, o arquivo `Inter-LICENSE.txt` precisa ir junto. O mesmo vale para a Instrument Serif (OFL 1.1, saudação e títulos), com `InstrumentSerif-LICENSE.txt`.

Os logos do Claude, Codex, Gemini e Grok em `ui/index.html` vêm do [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT). As marcas são das respectivas empresas e aparecem só para identificar cada serviço. Antes de publicar o Facet, confira as regras de uso de marca de cada uma.

O [rtk-oss](https://github.com/rtk-ai/rtk) 1.2.1 (Apache-2.0, build `rtk-oss`, não a `rtk` BUSL) comprime a saída dos comandos de shell no modo Código com o Claude. O binário é baixado por `scripts/fetch-rtk.ps1` ou `scripts/fetch-rtk.sh` (com SHA256 conferido), fica em `binaries/` (fora do git) e vai dentro do app em `rtk/`, junto de `LICENSE-rtk`. Sem o binário o Facet roda normalmente e só pula o rtk.

O realce de sintaxe dos blocos de código usa o [highlight.js](https://github.com/highlightjs/highlight.js) 11.9.0 (BSD-3-Clause, build "common" do cdnjs), vendorizado em `ui/vendor/highlight.js` com a licença em `highlight.LICENSE`. As cores em `ui/vendor/hljs-facet.css` são do Facet.

As cores, o vidro, as sombras, o gradiente da borda e as curvas de animação em `ui/style.css` vêm do `style.css` do obsidian-prism, que é GPL-3.0. Os valores foram reaproveitados; o HTML, as regras de CSS e o JS são do Facet. Se este repo um dia for publicado com código do prism (JS, CSS, shaders, sprites), ele inteiro precisa ser GPL-3.0.


Grok entra como quarto agente (`grok agent stdio`, login com `grok login`). No Windows as CLIs do npm são iniciadas via `cmd /C`, e `icons/` tem `icon.ico` gerado a partir do logo CD.
