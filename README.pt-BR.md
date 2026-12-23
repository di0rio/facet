<div align="center">

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/logo/final/facet-horizontal-on-light.svg">
  <img src="docs/logo/final/facet-horizontal.svg" alt="Facet" width="280">
</picture>

**Claude, Codex, Gemini, Grok, Cursor e OpenCode numa janela só, no seu próprio plano.**

Rust e Tauri · as CLIs oficiais, nunca as APIs dos modelos · menos tokens que o terminal · até 4 conversas lado a lado · times e bots

[Site](https://facet.di0rio.dev) · [Baixar](https://github.com/di0rio/facet/releases/latest) · [Um tour rápido](#um-tour-rápido) · [Como funciona](#como-funciona) · [Quanto ele economiza](#quanto-ele-economiza)

[English](README.md) · **Português (Brasil)**

<br>

<img src=".github/assets/facet-agents.webp" alt="Gravação do Facet: a tela de conversa nova muda de cor e de pet com cada agente, as barras de esforço ficam roxas no Ultracode, o Claude planeja uma mudança, executa e mostra o diff antes de cada edição, e o Ctrl+K abre mais três conversas lado a lado" width="100%">

</div>

<br>

Cliente desktop em Rust (Tauri) para conversar com Claude, Codex, Gemini, Grok, Cursor e OpenCode numa janela só, no lugar do Claude desktop. Cada agente veste as cores da própria empresa, sobre uma aurora desenhada nos mesmos pixels do pet dele.

Projeto pessoal e de código aberto (licença MIT, veja [LICENSE](LICENSE)). O Facet não é afiliado à Anthropic, à OpenAI, ao Google, à xAI, à Anysphere nem ao time do OpenCode. Cada pessoa usa as próprias contas e segue os termos de cada serviço.

## Um tour rápido

<img src=".github/assets/facet-team.webp" alt="Gravação de um time: o Claude divide um lançamento em três tarefas, Codex, Cursor e Grok trabalham nelas num quadro, e o Claude revisa o resultado" width="100%">

**Times.** O Claude planeja, você aprova, Codex, Cursor e Grok trabalham, e o Claude revisa o que voltou.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/chat.webp" alt="Uma conversa com o Claude: uma função em TypeScript e dois tópicos"></td>
<td width="50%"><img src="docs/screenshots/code.webp" alt="Cartão de permissão com o diff da edição que o Claude quer fazer"></td>
</tr>
<tr>
<td><b>Chat que gasta pouco.</b> Essa conversa inteira usou cerca de 1,3 mil tokens: o total fica embaixo do campo de mensagem.</td>
<td><b>A última palavra é sua.</b> Com "sempre perguntar", o modo Código mostra o diff antes de tocar no arquivo.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/split.webp" alt="Quatro conversas lado a lado, com Claude, Codex, Cursor e Grok"></td>
<td width="50%"><img src="docs/screenshots/bot.webp" alt="Um bot novo, montado a partir de uma frase"></td>
</tr>
<tr>
<td><b>Quatro agentes, uma janela.</b> Cada painel tem o próprio agente, modelo e pet.</td>
<td><b>Um bot é uma frase.</b> Diga o que ele faz e quando; o Facet lê o horário no texto.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/models.webp" alt="Menu de modelos do Claude, com as barras de esforço no pé, no Ultracode"></td>
<td width="50%"><img src="docs/screenshots/settings.webp" alt="Configurações: os agentes, o modelo padrão e as contas"></td>
</tr>
<tr>
<td><b>Nome real dos modelos.</b> Lidos do catálogo local do Claude Code, sem gastar token. As barras de esforço embaixo deles vão até o Ultracode.</td>
<td><b>Configurações.</b> Quais CLIs faltam e como instalar, várias contas por agente e o idioma.</td>
</tr>
</table>

<sub>Gravações e capturas reais do Facet 0.24, com respostas reais; a gravação do time é da 0.23. As gravações têm cortes e estão aceleradas. A interface aparece em inglês, que é o padrão; o português fica em Configurações → Geral → Idioma.</sub>

## Como funciona

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/facet-how-it-works-light.png">
  <img src=".github/assets/facet-how-it-works-dark.png" alt="O Facet roda cada CLI oficial como processo filho: claude -p pelo stream-json, e codex-acp, agy acp, grok agent stdio, cursor-agent acp e opencode acp pelo ACP. Cada CLI faz login com o próprio comando. O Facet nunca chama as APIs dos modelos e nunca lê seus tokens de login." width="100%">
</picture>

O Facet não chama as APIs dos modelos. Ele roda a CLI oficial de cada empresa como processo filho e conversa com ela pelo ACP (Agent Client Protocol), ou pelo stream-json do `claude` em modo headless. Cada agente usa o plano pago do próprio usuário, do jeito que os termos de cada empresa permitem. O motivo está em [docs/PLANO.md](docs/PLANO.md).

## Agentes

| Agente | Como o Facet roda | Login |
|---|---|---|
| Claude | `claude -p` (stream-json) | `claude` e depois `/login` |
| Codex | `codex-acp` | `codex login` |
| Gemini | `agy acp` (CLI do Antigravity) | `agy acp --login` |
| Grok | `grok agent stdio` | `grok login` |
| Cursor | `cursor-agent acp` | `cursor-agent login` |
| OpenCode | `opencode acp` | `opencode auth login` (opcional: tem modelos grátis) |

As Configurações mostram quais CLIs estão instaladas e com login, e o comando de instalação das que faltam.

## O que ele faz

- **Chat** enxuto: no modo Chat os agentes rodam sem os seus servidores MCP, plugins e arquivos de projeto, então cada turno gasta uma fração dos tokens.
- **Projetos**: um trilho à esquerda tem um bloco por pasta em que você trabalha, com o ícone do próprio projeto. Escolha um e a lista mostra as conversas dele, penduradas na branch git em que cada uma trabalha; o primeiro bloco mostra todas.
- **Modo Código**: o agente trabalha numa pasta que você escolhe, opcionalmente numa worktree git própria, e pede permissão antes de usar ferramentas (com diff nas edições). A barra de título e a linha embaixo do campo de mensagem mostram o projeto e a branch dele. Arquivos, mudanças e terminal são abas ao lado da conversa, ou por cima dela. Antes de um agente rodar pela primeira vez numa pasta, o Facet lista o que nela rodaria sozinho (hooks, ações liberadas sem perguntar, script de setup da worktree) e pergunta se você confia nela.
- **Depois que o agente termina** (modo Código): comente uma linha do diff e ponha na mensagem, faça o commit de tudo em Mudanças, envie a branch, crie o pull request e acompanhe o CI (com a CLI do GitHub, `gh`), ponha na mensagem o log de um check que falhou ou abra a pasta no seu editor. Nada disso chama um modelo.
- **Bots**: instruções salvas que um agente roda sozinho, a cada hora, todo dia, em dias úteis ou quando você pedir, com ou sem pasta. Cada um tem um rosto cortado da própria marca do Facet, em seis formas, e as facetas se separam quando você aponta para ele. Criar um é mandar uma mensagem: clique em Novo bot e escreva o que ele faz e quando ("todo dia às 9h, ..."). Sem horário no texto, ele roda quando você pedir. Cada bot é um contato no pé da lista, com a última coisa que disse, e clicar no nome abre as instruções e as execuções. Gastam do seu plano como uma conversa e rodam com o Facet aberto (na bandeja também vale). Cada execução é uma conversa nova que só recebe o fim da resposta anterior, então o bot não encarece com o tempo, e a execução agendada espera enquanto mais de 90% de um limite do plano estiver usado.
- **Times**: dê um objetivo a um líder e ele divide em tarefas para os outros agentes. Você edita e aprova o plano, cada tarefa roda na própria conversa (e na própria worktree, quando o time tem uma pasta git), e um quadro mostra o que está rodando, o que precisa de você e o que terminou. No fim o líder revisa o que voltou. Cada passo é um turno normal nos seus planos.
  - **Seus próprios agentes**: escreva os membros que quiser em Editar time: nome, quando o líder deve chamar, instruções e modelo, ou uma frase para o Claude escrever tudo. Eles rodam no Claude e ficam guardados como arquivos de agente do próprio Claude Code, em `~/.claude/agents`, então valem também no terminal; os que você já tem aparecem, junto com os de `.claude/agents` da pasta escolhida. Misture com os outros agentes ou deixe o time inteiro com o Claude. Do arquivo, o Facet usa nome, descrição, instruções, ferramentas, modelo e esforço; os outros campos (hooks, servidores MCP, skills, limite de turnos) ficam de fora.
- **Modos de permissão** do Claude no modo Código, ao lado do modelo (`Ctrl+Shift+M`): sempre perguntar, aceitar edições, automático (ações seguras passam) e **Planejar**, em que ele lê e escreve um plano sem mudar arquivo, e um botão executa o plano. **Lista de tarefas**: quando um agente ACP informa o plano dele, o passo atual aparece acima do campo de mensagem.
- **Código enxuto** (ligado por padrão, só no Claude): mantém as ferramentas, os seus `CLAUDE.md` e os seus subagentes, e deixa de fora o que pesa em todo turno:
  - plugins e hooks saem;
  - os servidores MCP só entram se você marcar em Configurações → Comportamento → Servidores MCP mantidos no ambiente enxuto;
  - as skills entram quando você chama com `/nome` na mensagem.
- **Saída de comando comprimida** pelo rtk no modo Código, no Claude e no Codex, sem mexer na sua config.
- **Várias conversas ao mesmo tempo**, até 4 lado a lado (`Ctrl+T` abre mais uma, `Ctrl+\` divide). A divisão volta igual quando você reabre o app.
- **Perguntar a mais agentes**: a primeira mensagem de uma conversa nova pode ir também para outros agentes, cada um no seu painel, lado a lado.
- **Cartões de subagente**: cada subagente que o Claude cria aparece na conversa com a tarefa, o que está fazendo, as ferramentas e os tokens.
- **Enxugar contexto**: acima de 80 mil tokens o anel de contexto fica âmbar. Com um clique, enquanto o cache do prompt está quente, o Claude resume a conversa com o próprio `/compact`; com o cache frio, o agente recomeça só com o texto da conversa, sem as saídas de ferramenta antigas. Depois de 1h parado (o cache expirou) o Claude faz isso sozinho, para uma conversa grande não ser gravada de novo pelo dobro do preço.
- **Histórico** em SQLite, com busca, renomear, fixar, arquivar, marcar como não lida, exportar em Markdown e voltar até uma mensagem. `Ctrl+F` busca texto dentro da conversa, e uma conversa vazia lista as que valem retomar. No Claude, refazer, editar e voltar até uma mensagem em até 55 minutos retomam a sessão naquele ponto: o agente guarda o que sabia (saídas de ferramenta e raciocínio) pelo preço de uma leitura de cache.
- **Importar conversas** que você teve no Claude Code ou no Codex: cada uma continua na pasta original, de onde parou. Os arquivos das CLIs são só lidos.
- **Continuar com outro agente** ("…" da barra de título → Continuar com): copia a conversa para outro agente, com a mesma pasta e worktree, levando uma transcrição curta das mensagens recentes. Serve para quando um plano bate o limite. Qualquer resposta também pode continuar numa conversa nova com o mesmo agente, daquele ponto.
- **Remote Control** nas conversas do Claude ("…" da barra de título → Remote Control): continue a conversa pelo app do Claude no celular ou em claude.ai/code, no mesmo processo do Claude, então uma mensagem de lá custa o mesmo que uma mandada daqui.
- **Claude atento ao cache**: trocar o modelo com muito contexto em cache avisa que a próxima mensagem regrava tudo, e a contagem de tokens pesa a leitura de cache pelo preço de cada modelo. Duas opções, desligadas por padrão: resumir conversas de 200 mil tokens ou mais antes de o cache expirar, e busca na web mais o seu `CLAUDE.md` global no Chat.
- **Uso do plano** do Claude e do Codex (janelas de 5h e 7d): uma barra por agente no pé da lista, e o anel do campo de mensagem com os detalhes e, no Claude, o que pesa no seu uso. Os tokens e o custo da semana do OpenCode também aparecem no anel. Tudo é lido do que as CLIs informam localmente, com aviso quando uma janela passa de 80% e de 95%. O Facet nunca lê os seus tokens de login.
- **Pet e tema**: por padrão o mascote e as cores seguem o agente. Em Configurações → Aparência → Pet e tema dá para fixar um pet e as cores dele (o Claude com o gato, por exemplo) com qualquer agente. Em algumas datas do ano os pets se fantasiam.
- **Modelo e esforço de raciocínio** por agente, num menu só (`Ctrl+Shift+E` vai direto ao esforço). O nível mais alto do Claude é o **Ultracode** (`--effort max`).
- **Paleta de comandos** (`Ctrl+K`): conversas pelo título ou pelo que foi dito nelas, projetos e todas as ações. `Ctrl+Enter` abre a conversa num painel novo, e `Ctrl+Shift+P` mostra só as ações.
- **Bandeja e notificações**: fechar a janela pode deixar o Facet rodando na bandeja (uma instância só), e uma notificação do sistema avisa quando um agente espera permissão enquanto você está em outra janela.
- Interface em **inglês ou português do Brasil** (Configurações → Geral → Idioma), com zoom em `Ctrl +` / `Ctrl −` / `Ctrl 0`.
- **Atualização automática** pelos GitHub Releases no Windows, no Linux e no macOS, verificada a cada meia hora e baixada em segundo plano (veja [docs/RELEASE.md](docs/RELEASE.md)).

## Quanto ele economiza

Seu plano tem limite de uso por 5 horas e por semana, e todo token que vai para o modelo conta. O Facet manda só o que a conversa precisa. Medido com as CLIs oficiais:

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/facet-savings-light.png">
  <img src=".github/assets/facet-savings-dark.png" alt="Terminal contra Facet. Editar o projeto e testar (modo Código, 2 turnos, Sonnet): US$ 0,20 contra US$ 0,08, 60% a menos. Refatorar, criar 4 comandos com testes e revisar (modo Código, 3 turnos, Sonnet): US$ 1,28 contra US$ 0,74, 42% a menos. Contexto fixo que vai em todo turno (modo Chat, Opus): cerca de 61.500 tokens contra cerca de 1.900." width="100%">
</picture>

<details>
<summary>Os mesmos números em tabela</summary>

**Modo Código**, o mesmo Claude no mesmo projeto, com os mesmos prompts. Os valores estão em preço de API, que é como o limite do plano é contado:

| Tarefa | Terminal (`claude`) | Facet |
|---|---|---|
| Editar o projeto e testar, 2 turnos (Sonnet) | US$ 0,20 | **US$ 0,08** (−60%) |
| Refatorar, criar 4 comandos com testes e revisar, 3 turnos (Sonnet) | US$ 1,28 | **US$ 0,74** (−42%) |
| O mesmo, com "Subagentes" desligado | — | **US$ 0,53**, terminou com 20 testes passando |

**Modo Chat**, contexto fixo que vai em todo turno (Opus): terminal **~61.500 tokens**, Facet **~1.900**.

</details>

**Codex:** o Facet gasta o mesmo que o `codex` no modo Código (+1,5% num "oi") e menos no Chat (16.842 contra 21.682 tokens). Com o rtk, os comandos de shell voltam mais curtos.

Na comparação com o Orca 1.4.282, a primeira medição deu 178.505 tokens no 1º turno contra 166.832 do terminal e 118.221 do Facet (Haiku).

O método, os números do Gemini e o motivo de cada diferença estão em [docs/COMPARATIVO.md](docs/COMPARATIVO.md).

## Instalar

Baixe o pacote do seu sistema na [última versão](https://github.com/di0rio/facet/releases/latest): Windows (NSIS/MSI), Linux (AppImage, `.deb`, `.rpm`) ou macOS (`.dmg` para Apple Silicon e Intel). Depois disso o app se atualiza sozinho. O build do macOS não é notarizado, então o Gatekeeper pergunta uma vez na primeira abertura.

## Rodar pelo código

No Linux, o Tauri precisa do WebKitGTK e das bibliotecas dele (`webkit2gtk-4.1`, `libsoup-3.0`, `gtk+-3.0`, `librsvg`). Confira a lista atual na documentação do Tauri 2. O primeiro build leva alguns minutos.

```bash
cargo run
```

No Linux, `scripts/install-desktop.sh` registra o binário no desktop para a dock e o Alt+Tab mostrarem o logo do Facet (o GNOME no Wayland só pega o ícone de uma entrada `.desktop`).

Antes de commitar (o CI roda o mesmo):

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo test
```

## Licenças

O código do Facet é MIT (veja [LICENSE](LICENSE)). As exceções:

- As fontes Geist e Geist Mono em `web/public/fonts/` são OFL 1.1 (Vercel) e vão embutidas no binário, então o `Geist-LICENSE.txt` precisa ir junto.
- Os logos do Claude, Codex, Gemini e Grok em `web/index.html` vêm do [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT). Os ícones do Cursor e do OpenCode são desenhos do Facet. As marcas são das respectivas empresas e aparecem só para identificar cada serviço.
- O [rtk-oss](https://github.com/rtk-ai/rtk) 1.2.1 (Apache-2.0, build `rtk-oss`, não a `rtk` BUSL) comprime a saída dos comandos de shell no modo Código com o Claude (por hook) e com o Codex (no PATH dele, com uma instrução de uma linha). `scripts/fetch-rtk.ps1` ou `scripts/fetch-rtk.sh` baixam o binário (com SHA256 conferido) para `binaries/` (fora do git), e ele vai dentro do app em `rtk/`, junto de `LICENSE-rtk`. Sem ele o Facet usa um `rtk` instalado no PATH, se esse aceitar `rtk hook claude`; se não, roda normalmente e só pula o rtk.
- O realce de sintaxe usa o [highlight.js](https://github.com/highlightjs/highlight.js) (BSD-3-Clause), via npm. As cores em `web/src/styles/hljs-facet.css` são do Facet.
- As primeiras cores por agente vieram do `style.css` do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism), que é GPL-3.0: só os valores, nunca o HTML, as regras de CSS ou o JS. As de hoje são as das próprias empresas (`web/src/styles/tokens.css`, fontes no [DESIGN.md](DESIGN.md)). Se este repo um dia tiver código do prism (JS, CSS, shaders, sprites), ele inteiro precisa virar GPL-3.0.
