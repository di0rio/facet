# Logo do Facet

**Ideia:** um cristal visto de cima. São quatro faces, uma por agente, que se encontram num ápice fora do centro. O nome do app é "faceta", e cada face é um agente na mesma interface.

## Construção

- Quadrado de 192 unidades num canvas de 256, com raio de canto de 52.
- O ápice fica em (172, 106), deslocado para cima e para a direita, como se a luz viesse de lá.
- Ângulos das faces:
  - de cima: 45°;
  - da direita: 15°;
  - de baixo e da esquerda: livres, para não alinhar com a grade.
- Vão entre as faces: 12 unidades no tamanho normal e 22 na versão pequena.
- Cada face é um path preenchido, sem stroke, máscara ou clip.
- O gerador fica fora do repo, em `facet_mark.py`, na pasta temporária desta sessão. Para mudar a geometria, edite os números acima direto nos SVGs ou reescreva o script.

## Cores

| Face | Agente | HEX |
|---|---|---|
| Canto superior direito | Claude | `#D97757` |
| Canto inferior direito | Gemini | `#4285F4` |
| Canto inferior esquerdo | ChatGPT/Codex | `#D9DAE0` |
| Canto superior esquerdo | Grok | `#8A8F98` |

- Fundo do app e do ícone: `#0B0B0E`.
- Texto do logo: `#F2F2F5` no escuro e `#111114` no claro.

## Arquivos (`final/`)

| Arquivo | Uso |
|---|---|
| `facet-mark.svg` | Símbolo colorido, de 48 px para cima |
| `facet-mark-small.svg` | Versão pequena com vão largo, até 32 px (é a da sidebar) |
| `facet-mark-black.svg`, `-white.svg`, `-mono-f2f2f5.svg`, `-tonal.svg` | Uma cor e tons de cinza |
| `facet-horizontal.svg`, `facet-stacked.svg`, `facet-wordmark.svg` | Logo com o nome, para fundo escuro |
| `*-on-light.svg` | As mesmas versões para fundo claro |
| `favicon.svg`, `favicon.ico`, `favicon-*.png` | Favicon |

Os ícones do app em `icons/` foram gerados a partir de `facet-mark.svg` com `npx @tauri-apps/cli icon`.

## Regras

- **Área livre** em volta do símbolo: o mesmo vão de uma face (cerca de 1/16 da largura).
- **Tamanho mínimo:** 16 px com `facet-mark-small.svg`. Abaixo de 48 px, use sempre a versão pequena.
- **Nome:** feito com o contorno da Inter SemiBold (OFL 1.1), com tracking de -0,02em. O texto já está convertido em path.
- **Não fazer:**
  - girar o símbolo;
  - trocar a ordem das cores;
  - juntar as faces sem o vão;
  - adicionar gradiente ou sombra;
  - esticar o símbolo.

## Marca registrada

Não houve busca de marca registrada. Antes de publicar, pesquise nos bancos de marcas e faça uma busca reversa de imagem.
