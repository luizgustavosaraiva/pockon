# O 3D do site

[English](site-3d.md) · **Português**

Como são feitos os gadgets que giram em [pockon.com](https://pockon.com), para qualquer pessoa refazer ou acrescentar uma placa.

## Imagens em inglês

Em `site/`, rode `bun 3d/english.ts` para gerar as imagens em inglês a partir dos filmes empacotados. Ele usa as mesmas telas de Início do design system das imagens em português, com data e Foco no idioma do catálogo do gadget. Dispensa um novo render do Blender. Rode `bun share.ts` para atualizar as imagens de compartilhamento e depois `bun build.ts`. Para `img/panel-en.webp`, capture Brain › Lists and notes em inglês, só com dados de exemplo, na largura de 390 pixels CSS e resolução dupla.

## Em um parágrafo

Cada placa é um modelo que um script monta no Blender, a partir do desenho de medidas e das fotos do fabricante. O Blender gera quadro por quadro **com a tela apagada**, em fundo transparente, e anota onde está o vidro em cada um. A página mostra esses quadros conforme a pessoa rola e põe sobre o vidro uma **tela viva**: a interface do próprio gadget, compilada para o navegador. Nada na tela é desenho feito para o site.

## As partes

| Arquivo | O que faz |
|---|---|
| `site/3d/round.py` | O modelo da Waveshare ESP32-S3-Touch-AMOLED-1.75C, com os materiais usados nas duas |
| `site/3d/square.py` | O modelo da Waveshare ESP32-S3-Touch-LCD-1.54 |
| `site/3d/scroll.py` | Luzes, câmera e movimento: `take` (a página inicial, 288 quadros, em que o gadget abre e o plugin se encaixa), `round` e `square` (uma volta de cada placa, 48 quadros) |
| `site/3d/pack.ts` | Transforma os quadros nos arquivos WebP de `site/film/` e faz as imagens paradas de `site/img/` |
| `site/gadget/web.c`, `build.sh` | A interface do gadget para o navegador (`pockon.wasm`) |
| `site/src/gadget.ts` | Mostra os quadros e põe a tela viva sobre o vidro |

## Fazer de novo

Foi feito com o Blender 5.3.1 e uma placa de vídeo com OptiX. Dentro de `site/`:

```sh
for t in take round square; do
  blender -b --disable-autoexec --python-exit-code 1 -P 3d/scroll.py -- $t --out <pasta> --size 1440 --spp 64
done
bun 3d/pack.ts <pasta>
```

- Para ver alguns quadros antes: `--size 640 --spp 24 --only 0,50,106`.
- Quadro que já está na pasta é pulado, então um render interrompido continua dali. `--again` refaz tudo.
- Um render por vez, sem mais nada pesado na placa de vídeo.
- Os PNGs gerados ficam fora do repositório. Os arquivos prontos de `site/film/` entram.

## Acrescentar uma placa

1. **Juntar** o desenho de medidas (largura, altura, profundidade, cantos, o vidro e a parte que acende) e fotos da frente, das costas e dos lados com botões e conectores.
2. **Modelar** num arquivo próprio, como `square.py`: 1 unidade são 10 mm, a tela olha para +Z, o topo é +Y, e `build()` devolve o pai de todas as peças. O vidro é uma peça à parte, preta.
3. **Conferir** alguns quadros ao lado das fotos antes do render inteiro: a proporção do vidro, os cantos e o lado de cada botão.
4. **Nomear** em `scroll.py` (a volta, as luzes) e em `pack.ts`, depois gerar e empacotar.
5. **Listar** em `site/boards.ts`, com os textos em `site/src/texts.en.json` e `site/src/texts.pt-BR.json`.
6. O dono aprova as imagens e então roda-se `site/deploy.sh`.

A Spotpear ESP32-S3-AI-1.54-MUMA ainda não tem modelo: espera as fotos. A tela dela tem os mesmos 240 por 240 pixels da Waveshare 1.54, então a tela viva é a mesma.

## O que aprendemos

- A tela é gerada apagada e posta depois: uma versão nova da interface não pede render novo.
- Os botões da Waveshare 1.54 ficam em cima, não na lateral. Olhar as fotos, não supor.
- As duas placas são vistas da mesma distância, então os tamanhos se comparam de verdade.
- Um arquivo por tomada, com os quadros um atrás do outro, deixa o primeiro aparecer enquanto os outros chegam. O celular recebe um menor (720 px).
