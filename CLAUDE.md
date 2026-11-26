# usage-vial

Contexto para continuar o projeto em qualquer máquina sem precisar explicar tudo de novo.

## O que é e o que o usuário quer

Projeto pessoal e privado: app desktop **nativo em Rust** que junta numa tela só o uso das assinaturas de IA pagas pelo usuário (Claude Pro/Max/Code, ChatGPT/Codex, Google AI/Antigravity, GitHub Copilot, Cursor).

Para cada serviço, o app deve mostrar:
- uso em relação ao limite, com horário de reset;
- custo e data da fatura;
- histórico de uso.

O visual deve ser **o mais próximo possível do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism)**: as paletas, os raios, as bordas finas e as vials (barras de uso).

O login deve ser simples, do tipo "loga e pronto": o usuário faz login uma vez nas CLIs oficiais e o app reaproveita esse login.

O plano completo, a pesquisa sobre de onde vem cada dado e as fontes estão em [docs/PLANO.md](docs/PLANO.md). Leia esse arquivo antes de implementar qualquer coletor.

## Decisões já tomadas (não reabrir sem motivo novo)

- **Rust nativo com egui/eframe (backend glow).** Tauri, Dioxus e qualquer UI em webview foram descartados porque o usuário quer nativo. Por isso também ficaram de fora Vite, Tailwind, Base UI e Biome.
- O tema segue o padrão do [deskline](https://github.com/luannzin/deskline): tokens como constantes num `look.rs`, `Visuals` aplicados globalmente, widgets próprios desenhados com o painter. O deskline não tem licença: estude o padrão, não copie código.
- As cores vêm do `style.css` do obsidian-prism (GPL-3.0). Só os valores foram reaproveitados. Se algum dia entrar código do prism (JS, CSS, shaders, sprites), o repo inteiro passa a ser GPL-3.0.
- **Login:** reaproveitar as credenciais das CLIs oficiais (`~/.claude/.credentials.json`, `~/.codex/auth.json`). Nunca usar o client OAuth da Anthropic ou do Antigravity num login próprio do app, porque isso pode suspender a conta. O Copilot usa o device flow oficial do GitHub.
- **Fatura:** não existe API para assinatura pessoal. Preço e data de renovação são cadastrados manualmente.
- **Nunca exibir dado inventado.** Sem coletor, a vial aparece vazia ("—").
- Os tokens das contas valem tanto quanto senha: guardar no keyring do sistema, nunca escrever em log, enviar cada um só para o host do próprio serviço. O app só lê; nunca altera nada nas contas.

## Estado atual

- Fase 1 concluída: janela com sidebar (lista de serviços e seletor das 4 paletas) e um card por serviço com as vials vazias.
- **Próximo passo: fase 2.** Implementar o coletor do Claude: ler `~/.claude/.credentials.json` e chamar `GET https://api.anthropic.com/api/oauth/usage` com o header `anthropic-beta: oauth-2025-04-20`. Os campos `five_hour` e `seven_day` vêm em 0–100. Mostrar no card do Claude.
- Fases seguintes em [docs/PLANO.md](docs/PLANO.md).

## Armadilhas conhecidas

- No **egui 0.37** a API mudou: a trait é `eframe::App::ui(&mut self, ui: &mut egui::Ui, frame)`, não `update`; o painel lateral é `egui::Panel::left(id).exact_size(..)`, não `SidePanel`; e os painéis recebem `.show(ui, ..)`. Quando a API não bater com o que você espera, confira o código-fonte em `~/.cargo/registry/src/`.
- egui não tem blur de fundo (`backdrop-filter`). Os menus de vidro do prism vão precisar de shader quando chegar a vez deles.
- Os endpoints de uso são internos e quebram sem aviso. Cada coletor fica isolado. Erro de parse vira um estado no card, nunca um crash.

## Convenções

- Responder em português do Brasil.
- Mensagens de commit em inglês, no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...), no imperativo e curtas.
- KISS e YAGNI: a menor solução correta. Não adicionar dependência antes da fase que precisa dela.
- Comentários explicam o porquê, não o que o código faz.
- Antes de dar uma tarefa por concluída:

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo build
```
