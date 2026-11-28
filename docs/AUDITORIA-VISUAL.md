# Auditoria visual

Feita em 2026-11-28 com as skills `impeccable`, `emil-design-eng`, `apple-design`, `improve-animations` e `find-animation-opportunities`, lendo `ui/` (somente leitura). Ninguém viu o app rodando: os itens marcados "a validar" dependem de conferir na tela.

## O que está bom (manter)

- Tema por agente com `@property` e fade de 400ms, aplicado pelo `theme.js` antes do primeiro paint (sem flash).
- Tokens derivados com `color-mix` (`--fg-2/3/4`, `--hover`) e curvas `--ease`, `--spring` e `--press` usadas de forma consistente.
- Borda prismática do campo de mensagem, com máscara e luz que segue o mouse. É o ponto mais fiel ao prism.
- Vidro nos menus, tooltip e campo de mensagem, com borda fina e brilho interno de 1px.
- Tipografia: título de 38px com tracking -.025em e corpo em 14px/1.45.
- Feedback de clique com `scale(.92/.985)` nos botões, menus entrando só com transform e opacity, `seg-thumb` interrompível e protegido por `.ready`.
- Mascote com pointer capture, parado quando a janela está oculta e sem custo dormindo.
- Fila de mensagens, `aria-disabled` com tooltip da fase e markdown renderizado no máximo uma vez por frame.

## Problemas, por prioridade

### Alta

1. **Saudação com o logo do Gemini** (`index.html:76`, `:14-19`, `:34`). O sparkle de 4 pontas usa o mesmo formato e o gradiente do Gemini (#4285F4, #9B72CB, #D96570, #F9AB00) e aparece com qualquer agente. O glifo `g-gemini` também é quase o logo. Trocar a saudação pelo CD ou por uma faceta própria com `fill: var(--primary)`.
2. **Física do mascote depende do refresh** (`mascot.js:124-138`). A queda usa `vy += 1.4` por frame, então em 144Hz cai 2,4x mais rápido. Usar dt: `g = 0.005 px/ms²`, `vy += g*dt`, `pos.y += vy*dt`, restituição .35. Cancelar o rAF anterior no `pointerdown`.
3. **Mascote solto sem inércia** (`mascot.js:154-161`). `vy = 0` no drop descarta a velocidade. Guardar os últimos 4-5 `pointermove` e passar a velocidade para a queda. O `clampX()` também dá um salto seco em X: animar.
4. **`prefers-reduced-motion` zera tudo** (`style.css:450-452`). Mata o fade de tema, o thumb e o indicador de streaming. Manter transições de cor e opacidade e zerar só as animações de movimento (`breathe`, `rise`, `menu-in`).
5. **Aura pesada** (`style.css:243-252`). Um layer de 1500px com `filter: blur(18px)` anima sem parar. Remover o blur (o radial-gradient já é suave) e pausar com `animation-play-state: paused` quando a janela estiver oculta ou sem foco.

### Média

6. **Menus sem saída** (`style.css:213-216`, `app.js:149`). Abrem em 220ms e somem na hora. Usar transition com `@starting-style` e saída de 120ms (`opacity 0`, `scale(.96)`). O `transform-origin` deve vir do gatilho, não de 20% e 80% fixos.
7. **Vidro quase opaco** (`style.css:35`, `:204`). `--menu-bg` com alpha .94 esconde o blur. Usar .72-.78 com `saturate(180%)`.
8. **Contraste baixo** (`--fg-4`, 36%). Rótulos, placeholder e "Nenhuma conversa ainda" ficam perto de 3:1. Subir para 46-48%.
9. **Sidebar anima o layout** (`style.css:152`, `:166`). `grid-template-columns` refaz o layout por frame, e `padding-inline` e a borda pulam sem transição. Animar `translateX` na sidebar, ou pelo menos dar transição ao padding e à borda.
10. **Luz da borda pula na saída do mouse** (`app.js:56-59`). Registrar `--rim-x` e `--rim-y` com `@property` e dar transição de 180ms.
11. **Overshoot do thumb** (`--spring`, y2 = 1.4). Pode vazar do trilho (a validar). Usar `cubic-bezier(.34, 1.2, .64, 1)`.
12. **Streaming refaz todo o HTML** (`app.js:276`). O `innerHTML` a cada frame quebra a seleção de texto no meio da resposta.
13. **Acessibilidade**: `#thread` sem `role="log"` e `aria-live="polite"`, erro sem `role="alert"`, dica "Pressione ↑" escrita em CSS `::after` (leitor de tela não lê), `.usage` focável sem `role`.

### Baixa

- `caret-color: rgb(91,137,214)` fixo; usar `var(--primary)`.
- Cores de estado fixas (#F5A623, #E5484D); criar `--warn` e `--danger`.
- Seletor de agente com 24px de altura; subir para 28px. Botões de ícone para 32px.
- `.send` e `.model-chip` sem feedback de clique.
- Foco do campo de mensagem sem estado visual (a transição de `box-shadow` não faz nada).
- Hovers sem `@media (hover: hover)`.
- `outline-offset: 2px` cortado pelo `overflow: hidden` da sidebar.
- Faltam `prefers-reduced-transparency` e `prefers-contrast: more`.
- Escape fecha o menu, mas o foco não volta ao chip de modelo; setas não funcionam no seletor de agente.
- Título com `background-clip: text` sem fallback.

## Animações que faltam

1. **FLIP do campo de mensagem** ao enviar a primeira mensagem: hoje ele teleporta do centro para o rodapé. Medir antes e depois e animar `translate` em 420ms com `--ease`.
2. Feedback de clique em `.send` (`scale(.95)`) e `.model-chip` (`scale(.97)`).
3. Mascote aparecendo e sumindo com fade e escala, no lugar de `hidden`.
4. Squash do mascote ao pousar (`scale: 1 .86`, 180ms).
5. Itens da fila entrando com `rise` de 240ms.

Rejeitadas: animar o autosize do textarea, fade por token no streaming, scroll suave no thread e crossfade do ícone de enviar.

## Vídeo do README do prism (`assets/screenshots/hero-dark.webp`)

O vídeo tem 192 quadros, em 1440×810. Ele foi gravado quadro a quadro a partir do código do próprio prism. Lido em 2026-11-28 nos quadros extraídos e no `ripple-core.js` e `home-ripple-host.js` (commit atual da `main`).

### O que aparece

1. **Campo de glifos no fundo** (`ripple-core.js`, `RIPPLE`):
   - Uma grade de caracteres monoespaçados (células de 7×15px, fonte de 10px), com 0-9 e a-z/A-Z, sendo 30% dígitos. Cada célula troca de caractere 2 vezes por segundo.
   - Alpha em repouso de .13 no escuro. Um ruído fractal (escala de 100px) cria "nuvens": regiões apagadas e regiões visíveis, que andam devagar (`cloudDrift: 8`).
   - "Respiração" com período de 10,5s e profundidade de .24.
   - Clicar no fundo solta uma **onda** (equação de onda numa grade: velocidade de 1100 perto e 80 longe, turbulência de .45). As células que a onda atravessa acendem com as cores do espectro e o brilho decai em 1,2.
   - **Horizonte**: um brilho na base que vai de azul-marinho a azul, ciano e gelo (`HORIZON_SPECTRUM`), com uma "nebulosa" de 3 lobos que giram devagar. É o azul que sobe do rodapé no vídeo.
   - Há um espectro por cor de destaque (`GLYPH_SPECTRA_DARK`): o código 1 é laranja (Claude), o 2 azul, o 3 roxo, o 4 âmbar e o 5 cinza. O tema por agente do Facet encaixa direto aqui.
   - Técnica: WebGL2 com um atlas dos glifos, fallback em canvas 2D e um worker. O campo dorme sem atividade, é testado a 165Hz e é ignorado em botões, campos de texto e na sidebar.
2. **Tela inicial**: saudação em fonte serifada, card de atividade em mapa de calor (quadrados roxos em tons diferentes, abas 7 dias / 30 dias / tudo) e uma linha "equivale a escrever 14,2 livros" com tokens, sessões e horário de pico. Ao lado fica o card de cota de 5h por modelo, com barras e porcentagem.
3. **Dois mascotes** (caranguejo laranja e gato roxo) em cima do canto direito do campo de mensagem.
4. **Campo de mensagem** com chip de modelo, chip de raciocínio ("Automático"), tokens por segundo, % de contexto e botão redondo de enviar.
5. **Só no vídeo** (montagem, não interface): a janela flutua em perspectiva 3D sobre o campo de glifos, uma luz diagonal passa pelo vidro e as bordas brilham. Serve de modelo para o vídeo de demonstração do Facet, não para o app.

### O que aplicar no Facet

1. **Campo de glifos próprio** no lugar da aura:
   - Primeiro em canvas 2D, com grade de 7×15, troca de caractere a 2Hz, máscara de ruído e brilho de horizonte na cor do agente. WebGL só se o canvas 2D pesar.
   - Ondas ao clicar no fundo e, talvez, um pulso fraco a cada resposta do agente.
   - Pausado quando a janela está oculta ou sem foco, e estático em `prefers-reduced-motion`.
   - Escrever o código do zero: o do prism é GPL-3.0. Os números acima são referência de comportamento.
2. **Saudação serifada** e troca do sparkle do Gemini (item 1 da prioridade alta).
3. **Cards de atividade e de cota** na tela inicial (fase 6). A cota do Claude já vem do `rate_limit_event`. O mapa de calor precisa do histórico das conversas (fase 5, SQLite).
4. **Um mascote por agente** em cima do campo de mensagem.
5. **Chips de tokens/s e de % de contexto** no campo de mensagem, só com dado real (regra do projeto: sem dado, mostra "—").
6. **Vídeo do README** no estilo do prism (perspectiva 3D e luz diagonal), usando a skill `portfolio-demo`.

## Segunda revisão (2026-11-28, depois da refatoração)

Feita com `emil-design-eng`, `apple-design` e `improve-animations` (a skill `review-animations` não existe nesta máquina). Ninguém viu o app rodando.

Quase todos os itens da primeira revisão estão resolvidos: física do mascote, reduced-motion seletivo, aura trocada pelo campo de glifos, menus com saída, contraste, acessibilidade e FLIP. Sobrou o seguinte.

### Bugs e travadas

1. **Alta: recolher a sidebar trava** (`glyphs.js:79-91`, `:224`). O `ResizeObserver` refaz o atlas, com centenas de `fillText` e um canvas novo, a cada frame dos 320ms. Agrupar o resize em rAF, reconstruir o atlas só quando `dpr`, `cw` ou `ch` mudarem, e não fazer nada quando `off()`.
2. **Média: a cor dos glifos muda de uma vez no fim do fade de tema** (`glyphs.js:226-236`). Fazer lerp das cores por 400ms no `frame()`.
3. **Média: flash do mascote na troca rápida de agente** (`mascot.js:322-344`). Começar a saída do estado atual: `commitStyles()` antes do `cancel()`, ou o computed style como primeiro keyframe.
4. **Média: o FLIP do campo de mensagem pula**. Duas causas (`app.js:292-302`, `:404-411`):
   - mede antes de limpar o rascunho, o que dá um salto de até cerca de 154px;
   - não cancela o FLIP anterior. Guardar `flipAnim`.
5. **Média: `pulse()` nunca aparece**, porque roda quando o campo já está oculto no chat. Remover, ou trocar por um pulso no `--rim-spot` do campo de mensagem.
6. **Média: leitor de tela relê o parágrafo** a cada frame do streaming (`#thread` com `aria-live`). Usar `aria-busy="true"` durante a resposta.
7. **Média: thumb do seletor persegue o resize da janela** com a mola. Tirar a transição durante o resize.
8. **Baixa: mascote nasce como Claude** até o `fonts.ready`. Ler `facet.agent` no init.
9. **Baixa: squash de pouso reinicia** em quiques seguidos. Cancelar o anterior; amplitude proporcional à velocidade.

### Visual e material (apple-design)

- Menu translúcido aberto sobre o campo de mensagem, que também é translúcido. Subir o alpha só do `.menu` para .88 e, opcional, materializar com blur de 6px para 16px na entrada. O menu de modelo fica dentro do `.composer`, que é backdrop root.
- `prefers-contrast: more` só reforça bordas. Subir também `--fg-3` e `--fg-4` e deixar o menu opaco.
- `--fg-4` a 47% dá cerca de 4,4:1. Subir para 50%.
- `.hero` sem `text-wrap: balance`. Corpo e textarea em px fixo: usar rem.
- Reduced-motion tira o `rise` por completo. Trocar por fade de 200ms. O `breathe-dot` ainda escala.
- Fonte mono no Windows: acrescentar `"Cascadia Mono", Consolas` antes de `monospace`.

### Manutenção

- Cerca de 17 durações soltas e duas curvas parecidas (`.23,1,.32,1` e `--ease`). Criar `--t-menu`, `--t-theme`, `--t-enter` e unificar.
- Regra `.mascot` duplicada e comentários desatualizados na sidebar e no `.aura`.
- `--menu-shadow` e `--composer-shadow` sem `@property` dão um salto discreto no fade.
- O seletor `[data-agent]` também casa com o canvas do mascote. Usar `:root[data-agent]`.

## Referências pedidas pelo usuário

- **Mascotes do prism**: um por modelo (caranguejo, gato, dragão, baleia), com empilhar, arrastar e modo arco-íris. Os sprites são GPL-3.0 e o "Clawd" é da Anthropic: desenhar mascotes próprios, um por agente (Claude, Gemini, Codex, Grok).
- **Mapa de calor** de atividade no estilo GitHub, com cota de 5h por modelo (fase 6).
- **Fundo de caracteres** com brilho subindo da base, na cor do agente: canvas no lugar da aura, pausado sem foco e desligado em reduced-motion.
