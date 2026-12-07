# Plano: Remote Control (v0.9.0)

Objetivo: continuar pelo celular (app do Claude) ou pelo claude.ai/code uma conversa do Claude aberta no Facet. Só para o Claude: Codex, Gemini, Grok, Cursor e OpenCode não têm nada parecido.

## Como funciona (medido em 2026-12-07, `claude` 2.1.337)

- A flag `--remote-control` é aceita e ignorada no `-p`. O caminho é o `control_request` do stream-json:
  `{"type":"control_request","request_id":"…","request":{"subtype":"remote_control","enabled":true,"name":"…"}}`.
- A resposta chega em menos de 2 s: `control_response` com `session_url` (`https://claude.ai/code/session_…`) e `bridge_session_id`. Depois vêm `system/bridge_state` `ready` e `connected` (também existem `reconnecting` e `failed`, com o motivo em `detail`). `enabled:false` desliga.
- Funcionou com as flags do Chat enxuto (`--disable-slash-commands`, `--tools ""`, `--strict-mcp-config`). O único bloqueio no código do CLI é o `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE`, que o Facet não usa.
- Uma mensagem mandada pelo claude.ai **não aparece** no stdout sem `--replay-user-messages`. Chegam só `command_lifecycle` (`queued`, `started`, `completed`) com o `command_uuid`, e a resposta traz `user_message_uuid`. O texto está no jsonl da sessão (`<config>/projects/<pasta codificada>/<sessão>.jsonl`), na linha com aquele `uuid`, com `origin.kind: "human"` e `clientPlatform: "web_claude_ai"`. Ele é gravado uns 30 ms depois do `started`.
- Ligar não chama o modelo. Um turno vindo do celular custa o mesmo que um digitado no Facet: mesmo processo, mesmo cache, mesmo `CLAUDE_CODE_ENTRYPOINT=facet`.

Fontes de outros projetos com o mesmo método: [polako #471](https://github.com/scharissis/polako/issues/471) (cada `--resume` gera um link novo; uma conta sem confirmação registrada liga sem perguntar; um processo morto deixa a sessão aberta no claude.ai) e [agent-orchestrator PR #487](https://github.com/f1uke/agent-orchestrator/pull/487). Não há documentação oficial: funciona hoje, sem garantia.

Bug conhecido da Anthropic: depois de bater o limite de 5h, o remote control não reconecta sem reiniciar a sessão ([claude-code #29219](https://github.com/anthropics/claude-code/issues/29219)).

## Regras de consumo

- O remote control nunca reinicia o processo sozinho: o cache seria escrito de novo.
- O processo com remote control ligado não é despejado por inatividade (`evict_idle`).
- Religar só quando o processo já ia reiniciar de qualquer jeito (troca de modelo, esforço ou flags, `/compact`, morte). O link muda, e a conversa mostra o novo.

## Etapas

1. **Ligar e desligar.** `Command::Remote { on, done }` e comando Tauri `remote_control(conv, id, on)`. Inicia a sessão se não houver uma viva. Recusa enquanto houver resposta em andamento, transcrição pendente (handoff, conta trocada) ou ponto de retomada (refazer, editar, "Voltar até aqui"): esses só vão ao Claude com a próxima mensagem digitada aqui. No ACP, responde que só o Claude tem remote control.
2. **`claude.rs`.** Envia o pedido, lê o stdout até a `control_response` do mesmo `request_id` (passando o resto por `handle`) e marca `Out.remote`. Depois de qualquer `spawn`, se o remote control estava ligado, religa e emite `ChatEvent::Remote { url }`. Se falhar ou cair (`bridge_state` `failed`), emite `Remote { url: None, error }`.
3. **Turno vindo do celular.** Entre turnos, `command_lifecycle` `started` lê o jsonl pelo `command_uuid` (algumas tentativas de 50 ms). Se for `origin.kind == "human"`, emite `ChatEvent::Remoteturn { text }`: `Out` grava a mensagem do usuário e marca a sessão como ocupada. Turnos que o próprio Claude começa (subagente em segundo plano) continuam como hoje. O `Turn` entre turnos passa a durar o turno inteiro, não uma linha. Parar funciona com `interrupt`.
4. **Interface.** Item "Remote Control" / "Desligar Remote Control" no menu "…", só em conversas do Claude. Ao ligar, mostra o link na conversa e copia para a área de transferência. `remoteturn` cria a bolha do usuário e a da resposta, como um envio local. `remote` mostra o link novo ou o motivo da queda. Em segundo plano (`bgEvent`), o turno marca a conversa como ocupada.
5. **Fechar o app.** No `shutdown`, manda `enabled:false` antes de matar o processo, para não deixar sessão aberta no claude.ai.
6. **Validação.** Testes da leitura do jsonl e da resposta do pedido; build release no Xvfb; um teste real com uma mensagem mandada do celular (precisa do usuário). Sobe a versão para 0.9.0 e registra em `docs/HISTORICO.md`.

## Fora do escopo

- Permissões do modo Código pedidas por um turno vindo do celular: o Facet mostra o pedido no PC; o lado do claude.ai não foi testado.
- QR code: pede dependência e esbarra na CSP.
- Remote control para os agentes ACP. A única saída que cobriria todos seria servir a interface do Facet por HTTP numa rede privada (Tailscale, por exemplo), um projeto bem maior.

## Estado

Começado no branch `feat/remote-control`: `Command::Remote`, os eventos `Remote` e `Remoteturn`, `Out.remote`, o comando `remote_control` e os braços no ACP. Faltam as etapas 2 a 6.
