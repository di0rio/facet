# Quanto o Facet gasta comparado ao terminal e ao Orca

Planos como o Claude Max, o ChatGPT Plus e o Google AI Pro não cobram por token, mas têm limite de uso: uma janela de 5 horas e outra semanal. Cada token que vai para o modelo sem necessidade come esse limite. Gastar menos por mensagem significa conseguir mandar mais mensagens antes de bater no teto.

Este documento junta o que medimos ao construir o Facet. Todos os números saíram de execuções reais das CLIs oficiais, com o `usage` que o próprio modelo devolve. Nada aqui é estimativa, a não ser onde está escrito que é.

## Por que um app gasta tokens que você nem vê

O modelo recebe o **contexto inteiro** a cada mensagem, não só o que você digitou. Junto com a sua pergunta vão:

- o system prompt da ferramenta (o do Claude Code é longo, feito para programar);
- a descrição de cada ferramenta disponível (Bash, Edit, Read e as outras);
- tudo que está na sua config global, como plugins, servidores MCP, a lista de skills e os subagentes.

Num terminal com uma config razoável, isso passa de 60 mil tokens **antes** da primeira palavra da conversa. O cache de prompt ajuda, porque os turnos seguintes leem esse bloco do cache, mas a leitura do cache também conta no limite do plano.

Para um chat, quase nada disso é usado. Para programar, as ferramentas são necessárias, mas o resto da config geralmente não.

## Modo Chat: perguntas e conversa

Claude CLI real, Opus, prompts curtos. "Gravado" e "lido" são tokens de cache.

| | Terminal (`claude`) | Facet, modo Chat | Redução |
|---|---|---|---|
| 1º turno, gravado | 61.470 | 1.862 | ~33× |
| 2º turno, lido | 61.470 | 1.190 | ~52× |
| 3º turno, lido | 61.616 | 1.878 | ~33× |
| Reiniciar o processo com `--resume`, regravado | 29.853 | 19 | ~1.500× |
| Custo do 1º turno, em preço de API | US$ 0,487 | US$ 0,016 | ~30× |

Numa conversa de 30 turnos, só o contexto fixo dá cerca de **1,8 milhão** de tokens relidos no terminal. No Facet fica em cerca de **55 mil**.

O que o Facet faz no modo Chat:

- roda o `claude` sem a config global (`--strict-mcp-config --setting-sources project --disable-slash-commands`);
- tira as ferramentas de código (`--tools ""`), já que uma conversa não precisa delas;
- troca o system prompt de programação por um curto e fixo, em português;
- não muda nada no prompt de um turno para o outro, para o cache nunca ser jogado fora.

Os outros agentes também ficaram mais leves no Chat, medido com a mesma mensagem:

| Agente | Antes | Facet | O que mudou |
|---|---|---|---|
| Codex ("oi") | 21.682 | 16.842 | MCPs, plugins, skills, memória e busca na web desligados só na sessão do Facet |
| Gemini via Antigravity | 14.704 | 10.565 | pasta de config vazia, sem as skills do usuário |

O que sobra no Codex é o prompt fixo do `codex-acp`, que não dá para tirar de fora.

## Modo Código: programar num projeto

Aqui as ferramentas são necessárias, então a comparação é justa: os três rodam o mesmo Claude, com as mesmas ferramentas de código, no mesmo repositório.

Teste: um projeto Node pequeno (`todo-cli`, 3 arquivos), modelo Haiku, dois prompts na mesma sessão. O primeiro foi "liste os arquivos e diga o que o projeto faz", e o segundo, uma pergunta curta sobre o mesmo projeto. Os números são a soma de todas as chamadas ao modelo dentro de cada turno (o agente faz várias enquanto usa ferramentas).

| Jeito de rodar | 1º turno | 2º turno |
|---|---|---|
| Orca 1.4.282 (Chat UI) | 171.628 + 6.877 do título = **178.505** | **61.895** |
| Terminal (`claude` 2.1.332, config padrão) | **166.832** | **60.059** |
| Facet, Código enxuto com rtk | **118.221** | **40.113** |

O Facet gastou **29% menos que o terminal no 1º turno e 33% menos no 2º**. Contra o Orca, a diferença foi de 34% e 35%.

### Tarefa grande (30/11/2026)

Sonnet, 3 prompts seguidos no mesmo projeto: refatorar em módulos, criar 4 comandos com testes, adicionar filtros e revisar tudo. Valores em preço de API, que é como o limite do plano é contado.

| Jeito de rodar | Custo | Terminou? |
|---|---|---|
| Terminal (`claude`, config padrão) | US$ 1,28 | não: um subagente ainda rodava quando o teste parou |
| Facet, Código enxuto com subagentes | US$ 0,74 | não: idem |
| Facet, Código enxuto sem subagentes | **US$ 0,53** | sim, 20 testes passando |

Cada subagente começa do zero, com o próprio prompt e as próprias ferramentas gravados de novo no cache: um só gravou de 41 a 66 mil tokens. Mesmo assim os subagentes vêm ligados: rodando num modelo mais barato (um `coder` no Sonnet com o principal no Opus, por exemplo), eles compensam. Quem quiser cortar esse custo desliga "Subagentes" em Configurações.

### Por que o Orca gasta mais que o terminal

Lemos o código do Orca para entender. Ele roda o Claude pelo Agent SDK com o system prompt padrão do Claude Code e carrega `settingSources: ['user', 'project', 'local']`, ou seja, toda a sua config global, como o terminal. Por cima disso ele soma os próprios servidores MCP e instruções extras. No 1º turno o Orca gravou 61 mil tokens no cache, contra 31 mil do terminal.

Ele também faz uma chamada a mais ao modelo só para dar nome à conversa (6.877 tokens no teste). O Facet usa a primeira mensagem como título e não gasta nada com isso.

O Orca tem coisas que o Facet não tem, como dezenas de agentes, app de celular e execução remota. A comparação aqui é só de consumo.

### O que o Código enxuto corta

Dados do evento `init` do Claude, antes e depois:

| | Config padrão | Código enxuto |
|---|---|---|
| Ferramentas | 59 | 30 |
| Servidores MCP | 5 | 0 (você escolhe quais entram) |
| Skills listadas no contexto | 115 | 22 |
| Plugins | 7 | 4 |

Continua funcionando:

- todas as ferramentas de código;
- o `CLAUDE.md` do projeto e o seu `CLAUDE.md` global, com as regras;
- os seus subagentes, passados com `--agents`;
- skills, chamadas pelo `/` quando você quiser em vez de ficarem listadas em todo turno.

O prefixo do prompt fica igual entre os turnos. No teste, o 2º turno leu do cache exatamente os 39.946 tokens que o 1º gravou.

### rtk: menos saída de comando no contexto

Quando o agente roda um comando, a saída inteira vira contexto. O Facet traz embutido o [rtk-oss](https://github.com/rtk-ai/rtk) (Apache-2.0), que resume a saída antes de o modelo ler. Um `git status` num repo novo vira duas linhas:

```
* No commits yet on master
?? a.txt
```

Vale para o Claude e o Codex no modo Código. O Codex só lê hooks de arquivo (o `hooks.json` global ou o `.codex/` do projeto), e o Facet não grava em nenhum dos dois. Por isso o rtk entra no PATH do processo, e o primeiro prompt pede o prefixo `rtk`. No teste, o Codex rodou `rtk git status` sozinho. No Antigravity, no Grok, no Cursor e no OpenCode o rtk ainda não entra.

## Outras coisas que não gastam token

- **Uso do plano:** o Facet lê com `claude -p /usage` e com o `/status` do Codex, que não chamam o modelo.
- **Título da conversa:** vem da primeira mensagem.
- **Respostas curtas:** uma regra curta no prompt pede respostas sem enrolação. Token de resposta custa umas 5× mais que o de entrada.
- **Várias contas:** cada conta é uma pasta separada da CLI. Trocar de conta quando bate o limite não gasta nada.

## Como medimos

- Data: 29/11/2026. Versões: Claude Code 2.1.332, Codex CLI 0.172.0, Orca 1.4.282, rtk-oss 1.2.1.
- Os tokens vêm do `usage` de cada resposta: o stream-json do `claude -p` e o transcript que o Claude grava em `~/.claude/projects/` (que é como medimos o Orca).
- O cache já estava aquecido nos testes do modo Código, como fica no uso normal.
- A tabela do modo Chat usou o Opus, e a do modo Código usou o Haiku, para gastar menos do plano nos testes. A proporção entre os jeitos de rodar é o que importa.
- No modo Código, o 2º prompt da medição do Facet pode ter tido outra redação.
- Os números do terminal dependem da config de cada pessoa. Quem tem menos plugins e MCPs vê uma diferença menor, e quem tem mais vê uma maior.
- O app desktop do Claude não foi medido em tokens. Pelo que vimos no contexto dele, ele soma instruções e MCPs próprios por cima do Claude Code, então deve gastar pelo menos o mesmo que o terminal.
