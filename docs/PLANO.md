# Plano

App desktop nativo em Rust que junta, numa tela só, o uso das assinaturas de IA pagas: quanto já foi gasto de cada limite, quando reseta, o histórico e quanto custa cada plano. O visual segue o obsidian-prism.

## Objetivo

- Uma janela com um card por serviço. Cada card mostra o plano e uma "vial" (barra de uso) por janela de limite, com o horário de reset.
- Histórico de uso guardado localmente, com gráfico.
- Cadastro manual de preço e data de renovação de cada plano, com aviso antes da cobrança.
- Login simples: você entra uma vez na CLI oficial de cada serviço e o app reaproveita esse login. As exceções são o Copilot, que usa o fluxo oficial do GitHub (device flow), e o Cursor, que precisa do cookie de sessão do site.

## Serviços e fontes de dados

Quase tudo abaixo é endpoint interno, sem documentação oficial. Funciona hoje e pode quebrar sem aviso. Cada coletor deve ficar isolado para que a falha de um não afete os outros.

| Serviço | Login | Uso vs limite | Histórico |
|---|---|---|---|
| Claude Pro/Max/Code | `claude login` uma vez; o app lê `~/.claude/.credentials.json` | `GET https://api.anthropic.com/api/oauth/usage` com `Authorization: Bearer` e `anthropic-beta: oauth-2025-04-20`. Campos `five_hour` e `seven_day`, com utilização em 0–100 e horário de reset. Planos enterprise vêm sem dados. | tokens nos `.jsonl` em `~/.claude/projects/` |
| ChatGPT / Codex | `codex login`; o app lê `~/.codex/auth.json` (ou `$CODEX_HOME/auth.json`) | `GET https://chatgpt.com/backend-api/wham/usage` com `Authorization: Bearer` e `ChatGPT-Account-Id`. `primary_window` (5h) e `secondary_window` (semanal), com `reset_at` em Unix. `primary_window` pode vir `null` em alguns planos. O token de acesso expira em cerca de 1h. | logs de sessão locais do Codex |
| Google AI / Antigravity | nenhum; o app conversa com o language server local enquanto o Antigravity está aberto | descobre o processo, extrai `--csrf_token` da linha de comando e testa as portas locais. Chama `RetrieveUserQuotaSummary`, com `GetUserStatus` como fallback. Retorna `remainingFraction` e `resetTime` por grupo de modelos, nas janelas de 5h e semanal. Alternativa mais estável: `agy -p /usage --output-format json` (versão 1.1.11 ou mais nova). | só o que o app gravar |
| GitHub Copilot | OAuth device flow do GitHub (oficial) | API interna `copilot_internal/user`: `quotaSnapshots.premiumInteractions`, `quotaSnapshots.chat` e plano. Reseta no dia 1 de cada mês, 00:00 UTC. | só o que o app gravar |
| Cursor | cookie `WorkosCursorSessionToken` (colado manualmente ou capturado numa janela de login) | `https://cursor.com/api/usage-summary` (não oficial) | exportação CSV de eventos de uso |

Custo e fatura: não achei API de fatura para assinatura pessoal em nenhum dos cinco serviços. O preço e a data de renovação são cadastrados manualmente no app.

## Riscos

- **Segurança:** tokens e cookies valem tanto quanto a senha da conta. Guardar no keyring do sistema, nunca escrever em log, enviar cada um só para o host do próprio serviço. O app só lê; nunca altera nada nas contas.
- **Termos de uso:** não usar o client OAuth do Antigravity nem o da Anthropic num login próprio do app. Há relato de que isso pode suspender a conta. Por isso o plano reaproveita o login das CLIs oficiais.
- **Fragilidade:** os endpoints internos mudam sem aviso. Tratar erro de parse como estado do card ("fonte mudou"), não como crash.
- **Visual:** egui não tem blur de fundo como o `backdrop-filter` do CSS. Os menus de vidro do prism usam `blur(16px) saturate(140%)`; para reproduzir, seria preciso um shader com várias passadas.

## Stack

- UI: `eframe`/`egui` com backend `glow` (OpenGL). Depois: `egui_plot` para os gráficos e `tray-icon` para a bandeja.
- Backend (a partir da fase 2): `tokio`, `reqwest` com `rustls`, `serde`, `rusqlite`, `keyring` e `directories`.
- Qualidade: `rustfmt` e `clippy`.

## Arquitetura alvo

```
src/
  main.rs
  look.rs          tokens do prism: 4 paletas, raios, bordas
  ui/              cards, vial, gráficos, configurações
  providers/
    mod.rs         trait Provider { async fn fetch(&self) -> Result<Snapshot> }
    claude.rs  codex.rs  antigravity.rs  copilot.rs  cursor.rs
  store.rs         SQLite com os snapshots ao longo do tempo
  billing.rs       planos e renovações cadastrados manualmente
```

`Snapshot` guarda o plano e uma lista de janelas `{ label, usado_pct, reset_em }`. Um agendador consulta cada serviço a cada cerca de 5 minutos.

## Fases

1. **Feito:** esqueleto egui, `look.rs` com as 4 paletas do prism, sidebar e cards com vials vazias.
2. Coletor do Claude e card com dados reais.
3. Coletor do Codex.
4. SQLite e gráfico de histórico.
5. Coletores do Antigravity, Copilot e Cursor.
6. Cadastro de planos e renovações, com alertas.
7. Acabamento: animação de mola (portar a lógica de `motion-engine.js`), shader da vial, bandeja e mascotes.

## Referências

- [CodexBar](https://www.mintlify.com/steipete/codexbar): faz quase isso em Swift para macOS. As docs dele explicam como consultar cada serviço: [Claude](https://www.mintlify.com/steipete/codexbar/providers/claude), [Copilot](https://www.mintlify.com/steipete/codexbar/providers/copilot), [Antigravity](https://raw.githubusercontent.com/steipete/CodexBar/main/docs/antigravity.md), [Codex](https://raw.githubusercontent.com/steipete/CodexBar/main/docs/codex.md), [privacidade](https://www.mintlify.com/steipete/codexbar/features/privacy).
- Crates Rust com coletores prontos: [burnrate](https://docs.rs/crate/burnrate/0.1.8/source/src/providers/claude.rs), [cship](https://docs.rs/crate/cship/1.7.1/source/src/usage_limits.rs), [codexusage](https://docs.rs/crate/codexusage/0.4.0/source/src/app/codex_limits.rs). Conferir a licença antes de copiar código.
- Claude: [claude-code#44328](https://github.com/anthropics/claude-code/issues/44328), [claude-code#34348](https://github.com/anthropics/claude-code/issues/34348).
- Codex: [codex-cli-usage](https://pypi.org/project/codex-cli-usage/), [openai/codex#10869](https://github.com/openai/codex/issues/10869), [engenharia reversa do Codex](https://apoorva87.github.io/RevEng101/UsageDashboard/Codex/docs/codex_reverse_engineering.html).
- Antigravity: [AntigravityQuota](https://github.com/Henrik-3/AntigravityQuota), [pedido de API oficial de cota](https://discuss.ai.google.dev/t/feature-request-official-read-only-quota-api-for-third-party-apps/188769).
- Cursor: [fórum sobre Usage API](https://forum.cursor.com/t/usage-api-cli-command/160967), [UsageButtons](https://pkg.go.dev/github.com/anthonybaldwin/UsageButtons/internal/providers/cursor), [cursor-usage](https://pypi.org/project/cursor-usage/).
- Copilot: [tokn-provider-copilot](https://docs.rs/tokn-provider-copilot), [GitHub Docs: requests](https://docs.github.com/en/copilot/reference/copilot-billing/request-based-billing-legacy/copilot-requests), [GitHub Docs: monitorar premium requests](https://docs.github.com/en/copilot/how-tos/manage-and-track-spending/monitor-premium-requests).
- Visual: [obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (GPL-3.0). Padrão de tema em egui estudado no [deskline](https://github.com/luannzin/deskline), que não tem licença: serve só de referência, sem copiar código.
