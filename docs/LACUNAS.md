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
| ~~Modo plano, com card para aprovar o plano~~ | Synara (`ProposedPlanCard`), Claude desktop | Feito no Claude: `composer/PermMenu.tsx`, com botão para executar embaixo do plano |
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
- SSH e máquina remota: Orca e Synara. O Remote Control do Claude já cobre parte. App de celular ficou fora de propósito (abaixo).
- Orquestração (um agente divide a tarefa entre outros, cada um numa worktree): Orca e Synara.

## Revisão de 21/12/2026

Comparado também com o T3 Code e o app do Codex. Ainda faltam, sem custo de token: preview do app, ditado, atalhos configuráveis, scripts do projeto, editar arquivo no painel, começar de uma issue, Mermaid e LaTeX. Com custo de token: pergunta lateral (`/btw`), tarefas agendadas, card de pergunta e orquestração.

## Fora de propósito

Projects, Artifacts, memória na nuvem e voz do claude.ai: decisão do `CLAUDE.md` (o Facet roda as CLIs e não chama a API dos modelos).

Para continuar leve e gastar pouco token (decidido em 24/12/2026):

- **Commit escrito por IA e correção automática de CI ligados por padrão:** gastam tokens em tarefa previsível. Se um dia existirem, só ligados à mão e com a estimativa do custo antes.
- **App de celular próprio:** manutenção demais para o tamanho do projeto. Por enquanto, o Remote Control das próprias CLIs; um modo web só depois de haver SSH maduro.
- **IDE completa (Monaco, LSPs residentes):** levaria a memória e o tempo de abertura ao patamar do Orca e do Synara (750 a 990 MB PSS, mais de 15 processos). Um editor enxuto no painel cobre quase todo o uso.
- **Agentes sempre rodando em segundo plano e enxames automáticos:** foi o que elevou a CPU parada no Orca (15,8 a 19,8% no `top`) e no Synara (33% no `top`, 74 a 76% pelo `/proc`), e multiplica o gasto das janelas de 5h e 7d. Bots e times continuam como estão: só com horário ou aprovação do usuário.
- **Enfeite visual pesado (canvas de design, ilhas flutuantes, animação contínua):** redesenha a tela sem necessidade. Animação nova precisa parar sozinha quando nada acontece.

## Validação que depende de login

Nada daqui conta como corrigido ou validado sem uma conta de verdade, conectada pelo login oficial de cada CLI. Na ordem:

1. **`claude`:** `/login`, respostas reais, `AskUserQuestion`, repetir de forma independente os números do `COMPARATIVO.md` (−60%, −42%, 1.862 contra 61.470 tokens) e da [issue #29](https://github.com/di0rio/facet/issues/29) (janela de 5h no Código contra o terminal), leitura das janelas de 5h e 7d, resumo automático depois de 1 h parado, importação de conversas, worktrees, bots e times.
2. **`codex`:** botão "Entrar", trocar de agente na mesma conversa (Claude ↔ Codex), várias contas e tarefas em paralelo nos times.
3. **`opencode`:** modelos pagos, troca de conta e as opções de economia fora do Claude e do Codex. No gratuito (`Big Pickle`) já responde.
4. **`gemini`, `grok` e `cursor`:** só quando for a hora de tirar o selo Beta deles (`BETA` em `web/src/lib/agents.ts`).

Antes de conectar qualquer conta, repetir o teste sem login: `--version` e `--help`, abrir sem `DISPLAY`, erros em português, envio bloqueado com o agente sem login, versão e selo em Agentes, Arquivos, Mudanças e CPU parada. Depois do `claude` e do `codex`, decidir se vale seguir com o resto do plano ou manter o Facet como app secundário focado em economia de tokens.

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
