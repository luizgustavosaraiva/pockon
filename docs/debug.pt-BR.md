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
| Versão | A próxima em desenvolvimento: `0.2.1-dev` depois da `v0.2.0` | A da tag (`v0.2.0` → `0.2.0`) |
| Console USB | Os comandos abaixo | Nenhum: a porta só mostra o log |
| Waveshare, medido | 81.287 bytes de RAM interna livre no início | 88.143 bytes (6,9 KB a mais), 5 KB a menos de código |

Não existe chave no gadget nem ajuste: um gadget com release não vira debug sem gravar pelo cabo, então ninguém que
pluga um cabo no gadget de outra pessoa consegue controlá-lo nem ver a tela dele. Quem desenvolve e quer um build
debug num gadget com release grava o próprio build, o que já faz pelo cabo de qualquer jeito.

Para gerar um release num computador (para medir, por exemplo): `POCKON_BUILD=release idf.py fullclean build`. Para
voltar: `idf.py fullclean build`. O tipo de build é lido quando o projeto é configurado, por isso a troca precisa da
limpeza.

As versões andam juntas: um build debug está sempre um patch à frente da release mais nova (`0.2.1-dev` depois da
`v0.2.0`, lida das tags do git), então ela não é oferecida a ele, e a próxima (`0.2.1`) é, quando sair. Instalar troca
o build debug por um release ([atualizações](updates.pt-BR.md)).

## O console

Um comando por linha na serial USB (115200, qualquer terminal), uma resposta para cada. A resposta vem depois que o
quadro causado pelo comando está no painel, então um print logo depois já mostra o resultado.

| Comando | Faz | Resposta |
|---|---|---|
| `shot` | Envia o que o painel mostra | `SHOT 466 466`, os pixels RGB565 em linhas base64, `SHOT END` |
| `open <tela>` | Abre uma tela pelo nome: `home`, `apps`, `app-style`, `settings`, `wifi`, `wifi-add`, `brightness`, `volume`, `screen-time`, `auto-off`, `cloud`, `update`, `about`, `power`, `stopwatch`, `timer`, `pomodoro`, `notices`, `assistant`, `plugins`, ou a de um plugin pelo id dele (`dice`) | `OK open` ou `ERR no screen <nome>` |
| `tap <x> <y>` | Um toque curto nesse pixel (0 a 239) | `OK tap` |
| `drag <x1> <y1> <x2> <y2> [ms]` | Um dedo arrastado de um ponto a outro em `ms` (300 por padrão, de 30 a 5000) | `OK drag` |
| `press home` / `press back` | Vai ao Início, ou volta (o toque curto no PWR) | `OK press` |
| `press plus [ms]` / `press boot [ms]` | Os botões que andam pelas telas; 600 ms ou mais é segurar | `OK press` |
| `battery` | Para onde foi a bateria desde que o cabo saiu pela última vez ([Economia de energia](power.pt-BR.md#para-onde-vai-a-bateria)) | uma linha a cada 5%, depois `OK battery` |
| `perf` | O que a tela custou desde o último `perf`: imagens por segundo, o tempo de cada uma, e quanto do tempo o laço principal trabalhou (esperar o chip de toque e o painel conta também) | uma linha, depois `OK perf` |
| `mem [all]` | A memória livre agora; com `all`, o que cada passo do começo ocupou e as pilhas das tarefas ([Memória](memory.pt-BR.md#medir)) | linhas `MEM`, depois `OK mem` |
| `strip <linhas>` | Desenha a imagem em faixas desse tanto de linhas até o gadget reiniciar | `OK strip <linhas>` |
| `server http://192.168.1.10:8765` | Liga o gadget a outro serviço, como um rodando no seu computador. Ele pede um código novo lá; `server default` o esquece, ou volta ao do seu build, e pede de novo | `OK server` |
| `remote` | Deixa um computador entrar pelo Wi-Fi, até o gadget reiniciar (abaixo) | `OK remote <endereço> <porta> <código>` |
| `state` | Qual tela está aberta e se está acesa | `STATE settings on 466x466` (`on`, `dim` ou `off`) |

Toques e botões seguem o mesmo caminho dos de verdade: com a tela apagada o primeiro só acende, um toque para o som de
encontrar, e o tempo de tela recomeça. Uma diferença na Waveshare: o chip de toque dela não tem interrupção, então um
dedo de verdade na tela apagada não é lido; o toque do console é, como as regras do core dizem.

## Sem o cabo

Para um gadget que precisa estar em outro lugar, como perto do roteador. Com o cabo ligado, `remote` começa a escutar e dá um
código, novo a cada vez que o gadget liga. Depois tire o cabo e use a mesma ferramenta com
`--port tcp:<endereço>:<porta>:<código>`. Só versões de desenvolvimento têm isso, só o cabo liga, entra um computador por vez,
e cinco códigos errados encerram. O que passa não é cifrado: use na sua própria rede. As imagens vão compactadas: 60 KB
numa tela redonda que ocupava 434 KB.

## A ferramenta

`bench/tools/pockon.py` envia os comandos e espera cada resposta. Cada argumento é um comando, ou vários separados por
`;`:

```sh
python3 bench/tools/pockon.py "open settings; scroll down; shot ajustes.png 2; tap 120 150; state"
```

Além dos comandos do console, ela tem `shot <arquivo> [escala]` (PNG, escala 2 dobra os pixels), `scroll up|down`,
`swipe left|right`, `edge up|down` e `wait <ms>`. `--port` escolhe outra porta (padrão `/dev/ttyACM0`). `bench/tools/screenshot.py`
só tira o print.

As posições para tocar estão nas telas do design system (`design/export/screens/`, 240×240; `design/export/round/`, 466×466) e no simulador (`sim/`),
que mostra as mesmas telas no navegador.

## Adicionando uma placa

O firmware de uma placa ganha o console do mesmo jeito: compilado só quando `POCKON_DEBUG` é 1, lendo linhas da porta
USB e transformando cada uma em `pk_ui_open`, `pk_ui_touch`, `pk_ui_button`, `pk_ui_screen_name` e
`pk_ui_screen_state` (veja `bench/ui/main/main.c`, "debug console").
