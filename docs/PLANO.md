# Plano

Facet é um cliente desktop em Rust (Tauri) para conversar com agentes de IA (Claude, Codex e Gemini) numa interface só, com o visual do obsidian-prism. Ele substitui o Claude desktop no uso do dia a dia. O uso de cada plano aparece como um painel secundário.

## Objetivo

- Uma janela de chat no lugar do Claude desktop: lista de conversas, área de mensagens, campo de mensagem e seletor de agente.
- Claude, Codex e Gemini na mesma interface, cada um usando o plano pago do próprio usuário.
- Respostas em streaming, markdown, blocos de código com destaque, pedidos de permissão para ferramentas, diffs e anexos.
- Visual o mais próximo possível do obsidian-prism: as 4 paletas, bordas finas, raios e a vial (barra de uso).
- Depois: uso e limite de cada plano, na vial do campo de mensagem e num painel.

## Restrição que define a arquitetura

Desde fevereiro de 2026, os termos da Anthropic dizem que o login dos planos Free/Pro/Max só pode ser usado no Claude Code e no Claude.ai. O bloqueio técnico começou em janeiro de 2026. Um app próprio **não pode** pegar o token do plano e chamar a API direto. Há uma notícia posterior sobre uma reabertura "com condições", que ainda não foi lida em detalhe: confira a página de termos atual antes de mudar esta decisão.

Por isso o Facet **nunca chama as APIs dos modelos**. Ele roda as CLIs oficiais como processos filhos e só desenha a interface. Quem usa o plano é sempre a ferramenta oficial, com o login que o próprio usuário fez nela.

Consequência: o Facet usa o Claude Code, não o claude.ai. Ficam de fora Projects, Artifacts, conectores, memória e histórico na nuvem, voz e Claude in Chrome. Em troca, Claude, Codex e Gemini ficam na mesma interface, com ferramentas, MCP e acesso a arquivos.

## Como conversar com as CLIs: ACP

O ACP (Agent Client Protocol) é um protocolo aberto criado pelo Zed. O Facet é o cliente, e cada CLI roda como um "agente" num processo separado, falando JSON-RPC por stdin/stdout. A interface é a mesma para todos os agentes.

| Agente | Como conectar | Observação |
|---|---|---|
| Gemini CLI | ACP nativo | o mais simples: começar por ele |
| Codex | adaptador `codex-acp` | login com `codex login` |
| Claude Code | `claude` em modo headless com saída `stream-json`, ou o adaptador `claude-agent-acp` do Zed | o adaptador usa o Claude Agent SDK, que os termos de fevereiro citam. Na dúvida, usar o `claude` headless, que é o próprio Claude Code rodando |

Em Rust: crate `agent-client-protocol` (5.6 em novembro de 2026), com a feature `process` para iniciar os processos dos agentes. A referência mais próxima é o painel de agentes do Zed, um cliente ACP em Rust de código aberto. Confira a licença antes de copiar qualquer trecho.

Verificado em 2026-11-26: `gemini --acp` (o `--experimental-acp` está obsoleto); os adaptadores mudaram para o npm `@agentclientprotocol/*`; o `claude -p` aceita `--input-format stream-json` com o processo vivo entre turnos.

## Stack

- App: Tauri 2. Backend em Rust; interface em HTML, CSS e JS puros em `ui/`, sem bundler. O projeto começou em egui, mas trocou para Tauri porque o egui não reproduz os efeitos do prism (vidro, gradientes, sombras, animações).
- Markdown e destaque de código (fase 1): escolher uma biblioteca pequena e copiar o arquivo para `ui/vendor/`, sem npm.
- Backend (a partir da fase 1): `tokio` e `agent-client-protocol`. Depois: `serde`, `rusqlite` para o histórico, `directories`.
- Qualidade: `rustfmt` e `clippy`.

## Arquitetura alvo

```
ui/
  index.html       estrutura e ícones SVG
  style.css        paletas e efeitos do prism
  app.js           comportamento da interface
  fonts/           Inter Regular, Medium e SemiBold (OFL 1.1) e a licença
src/
  main.rs          abre a janela; depois registra os comandos Tauri
  agents.rs        agentes disponíveis e como iniciar cada um
  acp/             cliente ACP: processo filho, sessão, streaming, permissões
  store.rs         SQLite: conversas e mensagens
  usage/           coletores de uso por plano (fase 6)
```

A interface nunca espera o agente: o cliente ACP roda numa task `tokio` no Rust e manda cada pedaço da resposta para o JS como evento do Tauri (`emit`). O JS chama o Rust por comandos (`invoke`).

## Fases

0. **Feito:** shell da interface com o visual do prism: fonte Inter, sidebar com "Nova conversa", conversas e "Aparência" (seletor de paleta), tela inicial com saudação e aura, campo de mensagem flutuante com seletor de agente. Envio e anexo desligados.
1. **Feito:** chat com streaming, markdown e blocos de código. Saiu junto com as fases 2 e 3: Claude headless (agente principal), Gemini por `gemini --acp` e Codex por `codex-acp`, ambos pelo crate `agent-client-protocol` 5.6. Falta testar o Gemini e o Codex com login.
2. **Feito:** Claude pelo `claude` headless (stream-json), não pelo adaptador.
3. **Feito:** Codex pelo `codex-acp`. O agente é escolhido por conversa. Depois entraram Grok, Cursor e OpenCode pelo mesmo `acp.rs`, e o Gemini passou para o `agy acp` (Antigravity CLI).
4. **Feito** (modo Código): pedidos de permissão para ferramentas, visualização de diffs, anexo de arquivos.
5. **Feito:** lista de conversas com busca, histórico salvo no SQLite (`src/store.rs`), retomada da conversa no agente e seletor de modelo. O Rust grava as mensagens conforme os eventos chegam; a interface só lê.
6. **Feito**, só com fontes locais (`src/usage.rs`), sem os endpoints da tabela abaixo: vial no campo de mensagem e painel com os limites de cada plano (pesquisa abaixo).
7. **Em parte:** mascotes feitos; falta a animação de mola (portar a lógica de `motion-engine.js`) e o shader da vial.

## Fase 6: de onde vem o uso de cada plano

Quase tudo é endpoint interno, sem documentação oficial. Funciona hoje e pode quebrar sem aviso. Cada coletor fica isolado, e erro de leitura vira um estado na tela, nunca um crash. Os coletores só **leem** credenciais das CLIs para consultar o próprio uso; nunca usam essas credenciais para conversar com o modelo.

| Serviço | Credencial | Uso vs limite |
|---|---|---|
| Claude | `~/.claude/.credentials.json` (após `claude login`) | `GET https://api.anthropic.com/api/oauth/usage` com `anthropic-beta: oauth-2025-04-20`. Campos `five_hour` e `seven_day` em 0–100, com horário de reset. Planos enterprise vêm sem dados. |
| ChatGPT / Codex | `~/.codex/auth.json` | `GET https://chatgpt.com/backend-api/wham/usage` com `ChatGPT-Account-Id`. `primary_window` (5h) e `secondary_window` (semanal), com `reset_at`. |
| Gemini / Antigravity | language server local do Antigravity, ou `agy -p /usage --output-format json` | `RetrieveUserQuotaSummary`, com fallback em `GetUserStatus`: `remainingFraction` e `resetTime` por grupo de modelos. |
| Copilot (opcional) | OAuth device flow do GitHub | `copilot_internal/user`: `quotaSnapshots.premiumInteractions` e `chat`. Reseta no dia 1, 00:00 UTC. |
| Cursor (opcional) | cookie `WorkosCursorSessionToken` | `https://cursor.com/api/usage-summary` (não oficial). |

Copilot e Cursor não são agentes do Facet. Eles só entram aqui porque o usuário também paga esses planos e pode querer ver o uso deles no mesmo painel. Se não quiser, corte as duas linhas.

Fatura: nenhum serviço tem API de cobrança para assinatura pessoal. Preço e data de renovação seriam cadastrados manualmente.

Segurança: tokens e cookies valem tanto quanto a senha. Guardar no keyring do sistema, nunca escrever em log, enviar cada um só para o host do próprio serviço. Não usar o client OAuth da Anthropic nem o do Antigravity num login próprio do app.

## Riscos

- **Termos de uso:** se a Anthropic restringir também o uso do Claude Code dentro de outra interface, a fase 2 muda. Releia os termos antes dela.
- **WebKitGTK no Linux:** blur e animações podem pesar mais que no Chromium. Medir quando a conversa tiver muitas mensagens.
- **APIs que mudam:** Tauri, ACP e os adaptadores mudam de versão com frequência. Fixar versões no `Cargo.toml` e ler o código-fonte quando algo não bater.

## Referências

- Termos da Anthropic sobre planos em apps de terceiros: [The Register](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access), [WinBuzzer](https://winbuzzer.com/2026/02/19/anthropic-bans-claude-subscription-oauth-in-third-party-apps-xcxwbn/), [VentureBeat (reabertura com condições)](https://venturebeat.com/ai/anthropic-reinstates-openclaw-and-third-party-agent-usage-on-claude-subscriptions-with-a-catch/).
- ACP: [lista de agentes](https://agentclientprotocol.com/overview/agents), [claude-agent-acp](https://github.com/zed-industries/claude-agent-acp), [codex-acp](https://github.com/agentclientprotocol/codex-acp), [crate agent-client-protocol](https://docs.rs/crate/agent-client-protocol/2.0.0/source/README.md).
- Uso dos planos: [CodexBar](https://www.mintlify.com/steipete/codexbar) e as docs de cada provedor ([Claude](https://www.mintlify.com/steipete/codexbar/providers/claude), [Copilot](https://www.mintlify.com/steipete/codexbar/providers/copilot), [Antigravity](https://raw.githubusercontent.com/steipete/CodexBar/main/docs/antigravity.md), [Codex](https://raw.githubusercontent.com/steipete/CodexBar/main/docs/codex.md)); [claude-code#44328](https://github.com/anthropics/claude-code/issues/44328); [codex-cli-usage](https://pypi.org/project/codex-cli-usage/); [AntigravityQuota](https://github.com/Henrik-3/AntigravityQuota); [fórum do Cursor](https://forum.cursor.com/t/usage-api-cli-command/160967); [GitHub Docs: Copilot requests](https://docs.github.com/en/copilot/reference/copilot-billing/request-based-billing-legacy/copilot-requests). Crates Rust com coletores prontos: [burnrate](https://docs.rs/crate/burnrate/0.1.8/source/src/providers/claude.rs), [cship](https://docs.rs/crate/cship/1.7.1/source/src/usage_limits.rs), [codexusage](https://docs.rs/crate/codexusage/0.4.0/source/src/app/codex_limits.rs).
- Visual: [obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (GPL-3.0). 
