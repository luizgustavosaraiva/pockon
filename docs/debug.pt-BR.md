# Builds debug e release

[English](debug.md) · **Português**

Um Pockon pode ser controlado inteiro pelo cabo USB: prints da tela, abrir qualquer tela, toques, arrastar (rolar
listas, passar as páginas do Início), os botões + e −, chaves, os botões físicos e ler qual tela está aberta. É assim
que quem desenvolve, ou um agente trabalhando junto, confere cada tela na placa de verdade sem tocar nela.

Só um build **debug** tem isso. Os builds **release**, os que as pessoas instalam, deixam isso de fora.

## Qual build é qual

| | Debug | Release |
|---|---|---|
| Quem recebe | Quem compila o firmware num computador (`idf.py build`) | Todo mundo, pela Release de uma tag no GitHub e pelas atualizações pela internet |
| Escolhido por | O padrão: `POCKON_BUILD` vazio ou `debug` | `POCKON_BUILD=release` (o `.github/workflows/release.yml` define) |
| Versão | `0.0.0-dev`, a não ser que `POCKON_VERSION` seja definido | A da tag (`v0.2.0` → `0.2.0`) |
| Console USB | Os comandos abaixo | Nenhum: a porta só mostra o log |
| Waveshare, medido | 81.287 bytes de RAM interna livre no início | 88.143 bytes (6,9 KB a mais), 5 KB a menos de código |

Não existe chave no gadget nem ajuste: um gadget com release não vira debug sem gravar pelo cabo, então ninguém que
pluga um cabo no gadget de outra pessoa consegue controlá-lo nem ver a tela dele. Quem desenvolve e quer um build
debug num gadget com release grava o próprio build, o que já faz pelo cabo de qualquer jeito.

Para gerar um release num computador (para medir, por exemplo): `POCKON_BUILD=release idf.py fullclean build`. Para
voltar: `idf.py fullclean build`. O tipo de build é lido quando o projeto é configurado, por isso a troca precisa da
limpeza.

A versão de um build debug é menor que a de qualquer release (`0.0.0-dev`), então o painel oferece a ele a release mais
nova, e instalar troca o build debug por ela. Para testar um build seu sem essa oferta, dê a ele uma versão acima da
mais nova: `POCKON_VERSION=0.2.1-dev idf.py build` (menor que `0.2.1`, maior que `0.2.0`).

## O console

Um comando por linha na serial USB (115200, qualquer terminal), uma resposta para cada. A resposta vem depois que o
quadro causado pelo comando está no painel, então um print logo depois já mostra o resultado.

| Comando | Faz | Resposta |
|---|---|---|
| `shot` | Envia o que o painel mostra | `SHOT 240 240`, os pixels RGB565 em linhas base64, `SHOT END` |
| `open <tela>` | Abre uma tela pelo nome: `home`, `apps1`, `apps2`, `settings`, `wifi`, `wifi-add`, `brightness`, `volume`, `screen-time`, `auto-off`, `cloud`, `update`, `about`, `power`, `stopwatch`, `timer`, `pomodoro`, `notices`, `assistant` | `OK open` ou `ERR no screen <nome>` |
| `tap <x> <y>` | Um toque curto nesse pixel (0 a 239) | `OK tap` |
| `drag <x1> <y1> <x2> <y2> [ms]` | Um dedo arrastado de um ponto a outro em `ms` (300 por padrão, de 30 a 5000) | `OK drag` |
| `press home` / `press back` | O toque curto nos botões BOOT e PWR | `OK press` |
| `state` | Qual tela está aberta e se está acesa | `STATE settings on` (`on`, `dim` ou `off`) |

Toques e botões seguem o mesmo caminho dos de verdade: com a tela apagada o primeiro só acende, um toque para o som de
encontrar, e o tempo de tela recomeça. Uma diferença na Waveshare: o chip de toque dela não tem interrupção, então um
dedo de verdade na tela apagada não é lido; o toque do console é, como as regras do core dizem.

## A ferramenta

`bench/tools/pockon.py` envia os comandos e espera cada resposta. Cada argumento é um comando, ou vários separados por
`;`:

```sh
python3 bench/tools/pockon.py "open settings; scroll down; shot ajustes.png 2; tap 120 150; state"
```

Além dos comandos do console, ela tem `shot <arquivo> [escala]` (PNG, escala 2 dobra os pixels), `scroll up|down`,
`swipe left|right` e `wait <ms>`. `--port` escolhe outra porta (padrão `/dev/ttyACM0`). `bench/tools/screenshot.py`
só tira o print.

As posições para tocar estão nas telas do design system (`design/export/screens/`, 240×240) e no simulador (`sim/`),
que mostra as mesmas telas no navegador.

## Adicionando uma placa

O firmware de uma placa ganha o console do mesmo jeito: compilado só quando `POCKON_DEBUG` é 1, lendo linhas da porta
USB e transformando cada uma em `pk_ui_open`, `pk_ui_touch`, `pk_ui_button`, `pk_ui_screen_name` e
`pk_ui_screen_state` (veja `bench/ui/main/main.c`, "debug console").
