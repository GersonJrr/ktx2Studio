# KTX2 Texture Budget — Downscale por camadas + mipmaps

> Guia reutilizável extraído de dois ajustes feitos no `final-whistle`:
> - `2130813` — `perf(assets): tiered KTX2 downscale (bg/winScreen full, symbols 512, rest 1024)`
> - `0d5b368` — `fix(assets): no mipmaps on full-res backgrounds/win-screens (airplane edge line)`
>
> **Importante:** os dois commits mexem SÓ em assets (`.ktx2` + `.atlas`). Nenhum código,
> nenhum arquivo em `config/` e nenhum arquivo do SDK foi tocado. É 100% pipeline de textura.
> Para aplicar em outro jogo, você reproduz as mesmas passadas de re-encode sobre os assets dele.

---

## TL;DR / problema que isso resolve

Quando o artista entrega tudo em resolução cheia (tipicamente atlas `2048×2048`), a VRAM
de textura estoura — neste jogo era **~128 MB**. Mas baixar tudo na mesma régua ("blanket
downscale") borra a arte de tela cheia (backgrounds/win-screens), que renderiza ~1:1.

A solução é um **orçamento por camadas**: cada categoria de asset recebe um teto de resolução
proporcional ao tamanho em que ela aparece na tela, e a decisão de mipmap é tomada por categoria.

| Passo | VRAM de textura |
|-------|-----------------|
| Tudo em resolução cheia / blanket | ~128 MB |
| Downscale por camadas (`2130813`) | ~70 MB |
| `--no-mipmap` em bg + win-screen (`0d5b368`) | ~64 MB |

---

## A régua: teto de resolução por categoria

Princípio: **o teto acompanha o tamanho de exibição, não o tamanho da entrega.**

| Categoria | Pasta | Teto (`--max-size`) | Mipmap | Por quê |
|-----------|-------|---------------------|--------|---------|
| **Backgrounds** | `assets/spine/background/`, `assets/sprites/background/`, `assets/ui/initial_screen/`, `assets/startScreen/` | **FULL** (sem corte) | **NÃO** | Tela cheia, renderiza ~1:1. Precisa ficar afiado. |
| **Win screens** | `assets/spine/win_screen/` | **FULL** | **NÃO** | Idem — ocupa a tela toda. |
| **Símbolos** | `assets/symbols/` | **512²** | **SIM** | Aparecem ~200 px na célula do reel. São o grosso da VRAM. |
| **Demais Spine** (transition, penalty, mascots, board, var, lifeBar, logo, botões…) | `assets/spine/*`, `assets/ui/board/` | **1024²** | depende* | Renderizam em tamanho médio; 1024 já cobre. |
| **TexturePacker / standalone** (ícones gameInfo, sprites soltos) | `assets/gameInfo/`, `assets/sprites/` | **FULL** | conforme entrega | Tamanho de render == tamanho em pixel; não dá pra cortar sem perder nitidez. |

\* O teto de **tamanho** (`--max-size 1024`) vale pra todos os "demais Spine". O **filtro de
mipmap** no `.atlas` (`MipMapLinearLinear` vs `Linear`) ficou ligado só onde havia risco real de
aliasing por minificação — símbolos e `transition` ficaram `MipMapLinearLinear`; goleiro/board/
mascot/var ficaram `Linear`. Ver a seção de mipmaps abaixo.

---

## Regra de mipmaps (a parte que pega)

Duas coisas independentes:

1. **O `.ktx2` contém (ou não) a cadeia de mips** — definido no re-encode (`--no-mipmap` remove a cadeia).
2. **O `.atlas` manda o GPU amostrar os mips** — a linha `filter:`:
   - `filter: MipMapLinearLinear,Linear` → usa mips (min com trilinear, mag linear).
   - `filter: Linear,Linear` → ignora mips (amostra sempre o nível base).

### Quando ligar mipmap (`MipMapLinearLinear` + cadeia no ktx2)
Quando a textura é **minificada** em tela (desenhada bem menor que o nativo). É o caso dos
**símbolos**: o atlas de 512² é mostrado em ~200 px na célula → sem mips, *aliasa/cintila*.
→ Símbolos **sempre** precisam de `filter: MipMapLinearLinear,Linear`.
(Já era um problema conhecido: re-aplicar a cada entrega nova do artista.)

### Quando DESLIGAR mipmap (`--no-mipmap` + `filter: Linear`)
Quando a arte é **tela cheia** e renderiza ~1:1 (backgrounds, win-screens). Dois motivos:

1. **VRAM**: a cadeia de mips de uma página gigante custa ~33% extra e não é usada → 70→64 MB.
2. **Artefato de borda** (o bug do `0d5b368`): a cadeia de mips gerada com filtro lanczos4
   "estoura" em bordas de alto contraste. No `bgBase`, a borda do **avião contra o céu** ganhava
   uma **linha branca fina** quando o background era minificado no mobile (0.18×–0.6×). Remover a
   cadeia de mips (`--no-mipmap`) mata a linha. Verificado: região do avião limpa em 0.18×–0.6×.

> Regra prática: **arte de tela cheia = sem mipmap**. Arte minificada (símbolo na célula) = com mipmap.

---

## Como reproduzir em outro jogo

A ferramenta usada foi o CLI **`ktx2-tools`** (comando `migrate`), aplicado em **passadas
escopadas por diretório**, cada uma com seu `--max-size`. Conceitualmente:

```bash
# 1) Símbolos → 512², com mipmap
ktx2-tools migrate assets/symbols           --max-size 512

# 2) Demais Spine + board → 1024²
ktx2-tools migrate assets/spine/transition  --max-size 1024
ktx2-tools migrate assets/spine/penalty     --max-size 1024
ktx2-tools migrate assets/spine/mascot      --max-size 1024
ktx2-tools migrate assets/spine/var         --max-size 1024
ktx2-tools migrate assets/ui/board          --max-size 1024
# (logo, botões, lifeBar etc. — mesma régua de 1024)

# 3) Backgrounds + win-screens → resolução cheia, SEM mipmap
ktx2-tools migrate assets/spine/background  --no-mipmap
ktx2-tools migrate assets/spine/win_screen  --no-mipmap
ktx2-tools migrate assets/sprites/background --no-mipmap
# (initial_screen / startScreen — full res; mipmap off se forem tela cheia)

# 4) Standalone / TexturePacker (gameInfo, sprites soltos) → full res
#    Mantém como vier; só re-encode se precisar trocar formato.
```

> Os números exatos (max-size 512 / 1024 / full) são para a régua deste jogo. Ajuste conforme
> o tamanho de render REAL do novo jogo — ex.: se os símbolos do novo jogo aparecem maiores
> na tela, talvez 768² em vez de 512². O princípio ("teto = tamanho de exibição") é o que migra.

### O que a passada faz no `.atlas`
- Reescreve `size:` (ex.: `2048,2048` → `512,512`) e recalcula todos os `bounds:`/`offsets:`.
- Em algumas categorias troca `filter: Linear,Linear` → `filter: MipMapLinearLinear,Linear`
  (símbolos, transition). Confira o filtro depois de rodar — **garanta que símbolos fiquem
  `MipMapLinearLinear`** e que **background/win-screen fiquem `Linear`**.

---

## Formato real dos KTX2 (verificado nos headers deste jogo)

> Importante: **os símbolos NÃO foram re-exportados da arte-fonte do artista.** O `ktx2-tools
> migrate` *re-encodou os próprios `.ktx2` que já existiam* — fez downscale `2048² → 512²` e
> regenerou a cadeia de mips. É transcode do container, não um export novo a partir do PNG.

Todos os KTX2 do jogo são **UASTC + supercompressão Zstd** (`vkFormat=0`, qualidade alta,
transcodável em runtime). Contagem de mips por categoria, lida do header:

| Categoria | Dimensão | Níveis de mip | Formato |
|-----------|----------|---------------|---------|
| Símbolos | 512² | **10** (cadeia cheia) | UASTC + Zstd |
| Backgrounds | full (1928×1864…) | **1** (sem mips) | UASTC + Zstd |
| Win screen | 2048² | **1** (sem mips) | UASTC + Zstd |
| Spine médio (transition/penalty/board…) | 1024² | **11** | UASTC + Zstd |
| Sprites standalone | nativo (~204²) | 8 | UASTC + Zstd |

512² = 10 níveis (512,256,…,1); 1024² = 11. `mips=1` significa cadeia removida (`--no-mipmap`).
Repare: o Spine médio **carrega** a cadeia de mips no `.ktx2` mesmo quando o `.atlas` está em
`filter: Linear` (não amostra). Quem realmente usa os mips são símbolos e `transition`
(`MipMapLinearLinear`). Custo pequeno; o grosso do ganho foi o downscale + tirar mip do tela-cheia.

## Receita pro SEU pipeline de exportação (PNG → KTX2)

No seu projeto você gera o KTX2 a partir do PNG, então não use `migrate` — embuta a régua direto
no export com o **`toktx`** (Khronos KTX-Software). As mesmas duas alavancas:

```bash
# SÍMBOLO → UASTC, Zstd, COM mipmap, redimensionado pra 512²
toktx --t2 --encode uastc --uastc_quality 2 --zcmp 19 \
      --genmipmap --resize 512x512 \
      --assign_oetf srgb \
      symbols/h1.ktx2  src/symbols/h1.png

# SPINE MÉDIO (transition/penalty/board/mascot/var) → 1024², COM mipmap
toktx --t2 --encode uastc --uastc_quality 2 --zcmp 19 \
      --genmipmap --resize 1024x1024 \
      --assign_oetf srgb \
      spine/transition/transition.ktx2  src/transition.png

# BACKGROUND / WIN-SCREEN → resolução cheia, SEM mipmap (omitir --genmipmap)
toktx --t2 --encode uastc --uastc_quality 2 --zcmp 19 \
      --assign_oetf srgb \
      spine/background/bgBase.ktx2  src/bgBase.png
```

Notas de mapeamento:
- `--encode uastc --zcmp 19` → reproduz o **UASTC + Zstd** que está nestes arquivos. (ETC1S/BasisLZ
  seria `--encode etc1s`/`--bcmp`: menor, porém qualidade pior — não é o que este jogo usa.)
- `--genmipmap` liga a cadeia de mips. **Presente** = símbolo/spine médio; **ausente** = tela cheia.
- `--resize WxH` aplica o teto da camada. Sem `--resize` = resolução cheia (backgrounds).
- Versões novas do KTX-Software usam `ktx create` em vez de `toktx` (não tem `--resize`: aí
  redimensione o PNG antes, ex. com ImageMagick `convert -resize 512x512`). Flags equivalentes:
  `ktx create --encode uastc --zstd 19 --generate-mipmap --assign-oetf srgb ...`.
- **O `.atlas` precisa casar com a decisão de mip:** se gerou com `--genmipmap`, a linha `filter:`
  do atlas correspondente tem que ser `MipMapLinearLinear,Linear`; se gerou sem mip, `Linear,Linear`.
  Símbolo com cadeia de mip mas `filter: Linear` desperdiça VRAM e ainda cintila.

> Regra de ouro do export: **`--resize` = tamanho de exibição** e **`--genmipmap` só se a textura
> for desenhada menor que o nativo.** Foi isso que tirou ~128 MB → ~64 MB de VRAM neste jogo.

---

## Checklist de validação (antes de commitar)

- [ ] VRAM de textura caiu pro alvo (~64 MB neste jogo; meça no seu).
- [ ] Símbolos: `.atlas` com `filter: MipMapLinearLinear,Linear` e sem cintilação na célula do reel.
- [ ] Backgrounds + win-screens: `filter: Linear,Linear`, KTX2 **sem** cadeia de mips, e
      **sem linha de borda** em elementos de alto contraste (testar minificado: 0.18×–0.6× / mobile).
- [ ] Nada quebrou no parser de Spine (os `.atlas` continuam batendo com os `.json`/`.skel`).
- [ ] Arte de tela cheia continua afiada (não foi borrada por um corte indevido).

---

## Armadilhas

- **Não baixe tudo na mesma régua.** O "blanket downscale" foi exatamente o que borrou os
  backgrounds e motivou o `2130813`. Background é full res, símbolo é 512.
- **Mipmap em tela cheia gera linha de borda.** Se aparecer um fio claro/escuro na quina de um
  elemento de alto contraste contra o fundo, suspeite da cadeia de mips → `--no-mipmap`.
- **Filtro do atlas é por entrega.** Toda vez que o artista reentrega um símbolo, o `.atlas`
  pode voltar pra `Linear` e o símbolo passa a cintilar. Re-aplicar `MipMapLinearLinear`.
- O `assets/mocks/analise.json` que aparece no diff do `2130813` é mock de RGS (dev), **não**
  faz parte da estratégia de textura — ignore ao migrar.
