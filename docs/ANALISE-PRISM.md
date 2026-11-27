# Análise do obsidian-prism: o que falta no Facet

Estudo feito em 2026-11-26 sobre o commit `41cc481` do [obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (v1.0.8-beta.3). Objetivo: listar o que o prism faz no visual e nas animações, comparar com o Facet e ordenar o que falta para chegar à interface completa, mascotes incluídos.

![Facet (embaixo) comparado com o prism (em cima)](analise/comparacao-facet-prism.png)

## Como o prism foi testado

- O repo do prism foi clonado e o **workbench** dele foi rodado (`node workbench/server.cjs`, porta local, só `127.0.0.1`). É o palco offline que o próprio prism usa para renderizar a interface sem o Antigravity. As capturas do README dele saem daí.
- A rota `/studio` ("Bipolar Studio") renderiza a interface completa: sidebar, tela inicial nos modos Code e Chat, campo de mensagem, mascotes e fundo animado. A rota `/` depende do CSS nativo do Antigravity, que não vem no repo, e abre sem estilo.
- **O prism não foi injetado no Antigravity**, que está instalado nesta máquina. Injetar exige abrir a porta de debug do Electron e alterar o atalho `.desktop` da IDE. Isso expõe a IDE a qualquer processo local e muda a configuração do usuário.
- Os valores abaixo foram lidos com `getComputedStyle` no navegador e no código-fonte (`motion-engine.js`, `dual-mascot-rig.js`, `ripple-core.js` e outros).

| Modo Code | Modo Chat |
|---|---|
| ![prism studio, modo Code](analise/prism-studio-code.jpg) | ![prism studio, modo Chat](analise/prism-studio-chat.jpg) |

## O que o prism faz

### Medidas reais (lidas no navegador)

| Elemento | Valor no prism | Facet hoje |
|---|---|---|
| Fundo da página (obsidian) | `rgb(14,15,18)` no Studio; o `style.css` do prism usa `#0B0B0E` dentro do Antigravity | `#0B0B0E` (fica: segue o `style.css`) |
| Fonte | Google Sans → fallback Inter | Inter |
| Campo de mensagem: raio | `24px` | `20px` |
| Campo de mensagem: fundo | `rgba(30,31,32,.9)` | card + 3,5% de foreground, 88% |
| Campo de mensagem: vidro | `blur(20px) saturate(1.35)` | `blur(16px) saturate(140%)` |
| Campo de mensagem: sombra | `inset 0 1px 0 rgba(255,255,255,.075), 0 14px 40px rgba(0,0,0,.34), 0 2px 10px rgba(0,0,0,.2)` | parecida, mais pesada |
| Campo de mensagem: padding | `10px 6px 6px` (os controles ficam colados na borda) | `14px 12px 12px 16px` |
| Texto digitado | `14px / 22.4px`, cursor `rgb(91,137,214)` | `15px / 1.55`, cursor padrão |
| Botão enviar | pílula clara `#E3E3E3`, 34px, sombra `0 2px 10px rgba(0,0,0,.24)` | círculo translúcido 32px |
| Seletor segmentado | fundo `rgba(255,255,255,.043)`, altura 30, padding 3, texto `11.5px/500` | parecido, texto 13px |
| Item ativo da sidebar | `linear-gradient(90deg, rgba(49,134,255,.11), rgba(92,198,252,.04) 55%, transparent)`, raio 12, altura 31, texto `12.8px/500` | ainda não existe (sem conversas) |
| Transição de hover | `160ms cubic-bezier(.2,0,0,1)` | `120ms ease` |
| Transição de clique | `transform 140ms cubic-bezier(.34,1.24,.64,1)` (afunda e volta com mola) | `scale(.985)` simples |

### Animações ativas na tela inicial

Medidas com `document.getAnimations()`:
- `agRowAuroraBreath` (3,6s, infinita): o item ativo da sidebar "respira".
- `agPillBreath` (3,6s): a pílula do modo ativo respira junto.
- `agOrbitSpin` (2,4s): spinner da sessão que está rodando.
- `agStarPulse` (2s): pulso do sparkle.
- Transições de 160ms nos mini caranguejos quando eles se mexem.

### Motor de movimento (`motion-engine.js`)

- Toda animação de interface usa **mola amortecida**: rigidez 260–380, amortecimento 20–32, massa 0,7–1,05.
- O pulo do gato: `springLinear()` resolve a equação da mola em JS e transforma o resultado numa curva CSS `linear(...)` com cerca de 40 amostras. A animação continua sendo CSS puro, rodando no compositor, mas com a física de mola de verdade. O resultado fica em cache por parâmetro.
- Quatro níveis de movimento (`off`, `subtle`, `standard`, `ultra`), e `prefers-reduced-motion` força `off`.
- Entrada em cascata (`stagger`): 28ms entre itens, no máximo 320ms.
- `glideIndicator`: o indicador do seletor desliza com essa mola.

### Fundo animado (canvas)

- **Ripple** (`ripple-core.js`, `home-ripple-host.js`): simulação de água rasa em **WebGL2**, com fallback em canvas 2D. Cada célula guarda altura e velocidade: `velocidade += (c² · laplaciano − amortecimento · velocidade) · passo`. As bordas têm amortecimento maior para a onda morrer sem refletir. O mouse "toca" a água. Na tela inicial ainda tem uma matriz ASCII.
- **Brilho da marca** (`ag-v2-brand-glow`): canvas próprio atrás do ripple.
- **Aura da conversa** (`conv-aura.js`): estados semânticos (ocioso, rodando, "afterglow" depois da resposta). No máximo 30fps enquanto roda; 1,2s depois de parar, cai para **0fps**.
- **Borda prismática** (`prism-rim-canvas.js`): canvas 2D que reage ao mouse. A luz da borda segue o ponteiro, e não é um gradiente fixo.
- **Cristal** (`crystal-prism-core.js`): o slider de esforço do raciocínio acende perto do cursor e apaga devagar quando ele se afasta, com um "brilho de despertar" frio.

### Mascotes (`dual-mascot-rig.js`, 230 KB)

- Pixel art **desenhada em canvas por código**, sem imagens. Grade com `PX = 3` (cada pixel lógico vale 3px CSS). Canvas principal de 96×84 (32×28 células). Mini caranguejos em 40×32.
- Relógio de animação discreto: `TICK = 100ms`, e `DOZE_TICK = 400ms` quando cochilam.
- Os sprites ficam codificados em strings compactas: paleta mais grade de símbolos, com cor de sombra `s` e pupila vertical `o`. Sem contorno preto, só blocos.
- **Cada modelo tem seu mascote**: `claude → clawd` (caranguejo laranja), `gemini → cat` (gato roxo), `gpt → dragon` (dragão), `deepseek → whale` (baleia).
- Poses: `idle`, `walk`, `lookNod`, `readAlong` (lê junto enquanto a resposta chega), `gaze`, `sleep` e `doze` (com bolhas de "z"). Piscam sozinhos e têm cauda lenta.
- Física: dá para arrastar e soltar (lançamento balístico) e empilhar em torre de até 5. A profundidade da pilha define a ordem de sobreposição.
- Adereços por espécie: chama do dragão, jato da baleia e outros.
- Easter egg: **4 cliques em 2,6s** num mascote ligam o modo arco-íris (`chroma-fx`, até 48 faíscas).
- Os mascotes ficam em cima do campo de mensagem e dormem quando não há atividade.

### Tela inicial no modo Code

- Saudação com a marca e o nome ("O que vamos fazer agora, Alex?") e um chip "CODE WORKSPACE READY" com pontos animados.
- Card de **atividade** em mapa de calor no estilo GitHub (7 dias / 30 dias / tudo), card de **cota de 5h** por modelo com barras, e uma linha de estatísticas.
- Campo de mensagem com o chip do modelo (glifo da marca, nome e esforço `HIGH`), o chip `Auto`, tokens/s, taxa de cache e um anel com o uso de contexto em %.

### Desempenho

- Tudo cai para **0fps quando está ocioso**, para quando a janela fica escondida (`visibilitychange`) e respeita `prefers-reduced-motion`. Isso aparece em todos os módulos.

## O que falta no Facet

Ordenado do mais barato e visível para o mais caro. "Precisa de dado" quer dizer que depende de uma fase do [PLANO](PLANO.md).

| # | O que falta | Como fazer no Facet (Tauri, HTML/CSS/JS) | Custo | Precisa de dado |
|---|---|---|---|---|
| 1 | **Feito.** Alinhar as medidas da tabela acima: raio 24, vidro `blur(20px) saturate(1.35)`, sombra, padding, texto 14px, cor do cursor, botão de enviar em pílula clara, seletor com texto 11.5px | só CSS em `ui/style.css` | baixo | não |
| 2 | **Feito.** Hover e clique com as curvas do prism (`cubic-bezier(.2,0,0,1)` 160ms; clique com `cubic-bezier(.34,1.24,.64,1)`) | só CSS | baixo | não |
| 3 | Motor de mola: função `springLinear` própria (resolver a mola e gerar `linear(...)`), níveis de movimento, cascata de entrada | `ui/motion.js`, ~80 linhas, escritas do zero a partir da física (não copiar o arquivo) | médio | não |
| 4 | Modo Code/Chat na sidebar (pílula no topo), com saudação e texto diferentes em cada modo | HTML + JS. Decidir o que o "Code" significa no Facet (sugestão: conversa com acesso a uma pasta de projeto) | médio | não |
| 5 | **Feito em CSS** (luz segue o mouse por `--rim-x/--rim-y`, sem canvas). Borda prismática que segue o mouse | canvas 2D atrás do campo de mensagem, redesenhado só enquanto o mouse se mexe | médio | não |
| 6 | Fundo com ripple de água | WebGL2 com fallback 2D; 0fps quando ocioso. Testar WebGL2 no WebKitGTK antes | alto | não |
| 7 | **Começado:** mascote do Claude em `ui/mascot.js`. **Mascotes** | ver a seção abaixo | alto | parcial (as poses "lendo" e "dormindo" dependem do estado do agente) |
| 8 | Lista de conversas com item ativo (gradiente + respiração de 3,6s), grupos por data e spinner de sessão rodando | HTML/CSS + dados do SQLite | médio | sim (fase 5) |
| 9 | Chip do modelo com glifo e esforço, e o slider de cristal | HTML/CSS + canvas | médio | sim (fase 5) |
| 10 | Vial de contexto, anel de %, tokens/s, cache | canvas + dados do ACP | médio | sim (fases 1 e 6) |
| 11 | Card de atividade (mapa de calor) e card de cota de 5h na tela inicial | HTML/CSS | médio | sim (fase 6) |
| 12 | Aura da conversa com estados (ocioso, rodando, afterglow) | evoluir a `.aura` atual com classes de estado + limite de fps | médio | sim (fase 1) |
| 13 | Texto chegando com fade suave ("velvet feathering") e cursor suave | JS na renderização das mensagens | médio | sim (fase 1) |
| 14 | Regras de desempenho: 0fps ocioso, pausa com `visibilitychange`, `prefers-reduced-motion` | o Facet já respeita reduced-motion; aplicar o resto em cada canvas novo | baixo | não |

## Mascotes no Facet

**Licença primeiro.** Os sprites e o código do rig são do prism (GPL-3.0). O "Clawd" é o mascote da Anthropic. Para uso pessoal e privado, tudo bem. Para publicar o Facet, desenhe sprites próprios e não use personagens de terceiros.

Plano para um rig próprio, menor que os 230 KB do prism:

1. **Formato de sprite:** uma paleta curta (`{ '.': transparente, 'b': corpo, 's': sombra, 'o': olho }`) e quadros como arrays de strings, um caractere por célula. Desenhar com `fillRect` numa grade `PX = 3`, sem suavização (`imageSmoothingEnabled = false`).
2. **Um mascote por agente**, como o prism faz: Claude, Codex e Gemini, cada um com uma espécie e uma cor. Troca junto com o seletor de agente.
3. **Relógio discreto:** `TICK = 100ms` com `setInterval` só enquanto o mascote estiver visível e acordado. Cochilando, um tick a cada 400ms. Dormindo, zero.
4. **Poses ligadas ao estado do agente:**
   - `idle`, piscando de tempos em tempos;
   - `readAlong` enquanto a resposta chega;
   - `doze` depois de 60s sem atividade, e `sleep` depois disso.
5. **Interação:** arrastar com o ponteiro e soltar com gravidade simples (posição, velocidade, quique no chão do campo de mensagem); empilhar até 5. Easter egg opcional de 4 cliques.
6. **Lugar na tela:** em cima da borda do campo de mensagem, como no prism, sem cobrir o texto. Um botão em "Aparência" desliga os mascotes.

Comece por um mascote, duas poses (`idle` e piscar) e o arrasto. As outras espécies e poses vêm depois.

## Ordem sugerida

1. Itens 1 e 2 (meia hora, efeito grande: acaba com a sensação de "quase igual").
2. Item 3 (motor de mola). Todas as animações seguintes dependem dele.
3. Item 7 (mascotes, primeiro um só). É o que mais dá identidade.
4. Itens 4 e 5.
5. Fase 1 do plano (chat de verdade). Ela destrava os itens 10, 12 e 13.
6. Item 6 (ripple em WebGL2), depois de confirmar que o WebKitGTK aguenta.
7. O resto acompanha as fases 5 e 6.

## Não verificado

- As animações foram vistas no workbench, que roda no Chromium do painel do navegador. No Facet, o webview é o WebKitGTK. Blur, `linear()` e WebGL2 precisam ser testados no app de verdade.
- A injeção real no Antigravity não foi testada (o motivo está no início deste documento).
- A sequência completa dos mascotes (empilhar, arrastar, arco-íris) foi lida no código, não exercitada na tela.
