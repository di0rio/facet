# O que falta no Facet

Comparação com o Synara, o Orca e o Claude desktop, feita em 14/12/2026. Synara e Orca foram lidos pelo código (estrutura de componentes, módulos e atalhos, não arquivo por arquivo). O Claude desktop é fechado: a parte do Código veio da documentação e do changelog, e a parte do Chat veio de guias de terceiros, que se contradizem sobre voz no desktop.

Resumo: Synara e Orca viraram IDEs completas. Não vale correr atrás de tudo. O Facet ganha em economia de tokens, cuidado com o cache e uso dos planos; falta o básico de chat e o fluxo depois que o agente termina o código.

## Prioridade 1: chat

| Falta no Facet | Quem tem | Por quê |
|---|---|---|
| ~~Buscar dentro da conversa (Ctrl+F)~~ | Synara (`ThreadFindBar`, `chat.find`), Orca | Feito: `thread/FindBar.tsx` |
| ~~Fixar, arquivar e marcar como não lida~~ | Synara (`ThreadPinToggleButton`, `thread.archive` com desfazer, `thread.markUnread`) | Feito: menu da conversa |
| Card de pergunta do agente (opções para escolher) | Synara (`UserInputQuestionForm`), Claude desktop | Não há tratamento de `AskUserQuestion`; a pergunta chega como texto |
| Lista de tarefas do agente (TodoWrite como checklist) | Synara (`TaskListCard`, `TaskProgressSteps`), Claude desktop | Feito para os agentes ACP que mandam `plan` (`home/Tasks.tsx`). Falta no Claude: a ferramenta entraria em todo pedido, então só com o bench |
| Modo plano, com card para aprovar o plano | Synara (`ProposedPlanCard`), Claude desktop | Injeta instruções extras no turno. As permissões já têm três opções (ações seguras, edições, sempre perguntar) |
| Ditado por voz | Orca (`dictation/`, modelo local), Synara (`ComposerVoiceButton`) | Não existe no Facet |
| ~~Paleta de comandos~~ | Orca (`cmd-j`), Synara | Feito: `CommandPalette.tsx` (Ctrl+Shift+P) |
| ~~Arrastar arquivo para o composer~~ | Orca, Synara | Já existia: o `Main` aceita o drop no chat inteiro |
| Atalhos configuráveis | Synara (`KEYBINDINGS.md`, ~60 comandos), Orca | O Facet tem uns 8 atalhos fixos |

## Prioridade 2: modo Código, depois que o agente termina

| Falta | Quem tem |
|---|---|
| ~~Comentar numa linha do diff e mandar de volta ao agente~~ (feito) | Orca (`diff-comments`), Claude desktop, Synara (`FileLineCommentBox`) |
| ~~Commit, push e PR~~ (feito: `src/forge.rs`, `dock/Ship.tsx`; título e descrição saem dos commits). Mensagem gerada do diff fica de fora: gasta tokens | Synara (`GitCommitDialog`, `GitCreatePrDialog`), Orca (`source-control`), Claude desktop |
| ~~Status do CI~~ (feito, com o log da falha indo para a mensagem). Correção automática fica de fora: gasta tokens sem ninguém pedir | Claude desktop, Synara (`pullRequestAutoFix`), Orca |
| Preview do app (navegador embutido, clicar num elemento e colar no chat) | Os três |
| Scripts do projeto (rodar teste ou build num botão) | Synara (`ProjectScriptsControl`) |
| ~~Abrir no editor (VS Code, Zed...)~~ (feito) | Synara (`editor.openFavorite`), Orca |

## Prioridade 3: grandes, pensar antes

- ~~Automações agendadas~~ (feito: bots, por horário). Disparo por evento (CI, webhook, Slack) falta: os três.
- Tema claro e densidade: Synara. Encaixa no redesign.
- SSH, máquina remota e app de celular: Orca e Synara. O Remote Control do Claude já cobre parte.
- Orquestração (um agente divide a tarefa entre outros, cada um numa worktree): Orca e Synara.

## Revisão de 21/12/2026

Comparado também com o T3 Code e o app do Codex. Ainda faltam, sem custo de token: preview do app, ditado, atalhos configuráveis, scripts do projeto, editar arquivo no painel, começar de uma issue, Mermaid e LaTeX. Com custo de token: pergunta lateral (`/btw`), tarefas agendadas, card de pergunta, modo plano e orquestração.

## Fora de propósito

Projects, Artifacts, memória na nuvem e voz do claude.ai: decisão do `CLAUDE.md` (o Facet roda as CLIs e não chama a API dos modelos).

## Onde o Facet já ganha

Economia de tokens medida (−42% a −60% no modo Código), aviso de cache ao trocar de modelo, "Enxugar" a conversa, continuar a conversa com outro agente. Ver `docs/COMPARATIVO.md`.

## Fontes

- T3 Code: https://github.com/pingdotgg/t3code
- Codex: https://learn.chatgpt.com/docs/features
- Synara: https://github.com/Emanuele-web04/synara
- Orca: https://github.com/stablyai/orca e https://betterstack.com/community/guides/ai/orca-ai/
- Claude Code desktop: https://code.claude.com/docs/en/desktop e https://code.claude.com/docs/en/desktop-changelog.md
- Preview, review e merge: https://claude.com/blog/preview-review-and-merge-with-claude-code
- Redesenho do Claude Code desktop: https://macrumors.com/2026/04/15/anthropic-rebuilds-claude-code-desktop-app
- Guias de terceiros sobre o Chat: https://fast.io/resources/claude-desktop-app-guide/, https://suprmind.ai/hub/claude/features/, https://www.barside.space/content/claude-desktop-app-vs-browser
