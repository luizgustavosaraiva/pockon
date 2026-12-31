# API do core

[English](core-api.md) · **Português**

O que o core oferece ao código de um plugin, e as regras que esse código segue. A API inteira é um cabeçalho comentado,
[`gadget/include/pockon/plugin.h`](../gadget/include/pockon/plugin.h); esta página é o mapa.

Versão 0.13. Até a versão 1 ela pode mudar sem aviso, e um plugin feito para outra versão maior é recusado.

## A forma de um plugin

```c
PK_PLUGIN(init, on_event)
```

`init` recebe a API e guarda o ponteiro. Dali em diante o plugin só roda dentro de `on_event`, um evento por vez.

| Evento | Quando |
|---|---|
| `PK_EV_START`, `PK_EV_STOP` | Foi carregado, porque a pessoa o abriu ou algo chegou para ele; vai sair: a última chance de guardar |
| `PK_EV_OPEN`, `PK_EV_CLOSE` | Uma tela dele apareceu, ou saiu. A 0 é a que os apps abrem |
| `PK_EV_DRAW` | Desenhar uma tela, inteira, sobre preto. Pode vir várias vezes para uma imagem só, então não muda nada |
| `PK_EV_ACTION` | A pessoa usou um botão ou uma área, pelo toque ou pelos botões do gadget |
| `PK_EV_TAP` | Um toque onde não havia nenhum dos dois |
| `PK_EV_TIMER` | Um timer que ele pediu |
| `PK_EV_LANGUAGE` | O gadget trocou de idioma |
| `PK_EV_ANSWER` | O que o serviço respondeu ao `ask`, ou por que não respondeu |
| `PK_EV_MESSAGE` | A plataforma dele mandou algo (`messages:receive`), também com o plugin fechado |
| `PK_EV_PAGE` | A pessoa deslizou para outra página da tela dele |
| `PK_EV_HEARD` | O que a pessoa disse para ele, em palavras, ou por que não deu |
| `PK_EV_SAID` | O que ele pediu para falar foi falado, ou por que não deu |

Duas das telas dele são abertas pelo core, quando a pessoa permitiu: `PK_SCREEN_HOME` no lugar do Início, e
`PK_SCREEN_SETTINGS` pela linha dele em Ajustes. Ele desenha as duas como qualquer outra.

## O que ele pode fazer

| Para | Funções |
|---|---|
| Telas com a cara do gadget | `title`, `button` (um, ou dois lado a lado), `paragraph`, `toast`, `cue` (os sons do core) |
| Desenhar as próprias | `rect`, `text`, `pixel_text`, `art` (pixel art), `icon`, `image` (uma imagem própria, nos pixels do painel; `pixels` diz quantos), `area` (faz um desenho aceitar toque), `tone` (a paleta) |
| Qualquer tela | `canvas` (tamanho, redonda ou não, menor toque), `span` (a largura livre numa altura da redonda) |
| Mais de uma tela | `push`, `pop`; o gesto de voltar sempre funciona, e é do core |
| Tempo | `now_ms`, `clock`, `timer`, `timer_stop` |
| Memória | `alloc`, `free`: memória externa, até o `ram_kb` do manifesto |
| Lembrar | `get`, `set`: até 480 bytes, guardados por nome |
| Seus textos e arquivos | `t`, `language`, `asset` (lido na flash, sem cópia) |
| A outra metade dele, no serviço | `ask` ([abaixo](#falar-com-o-serviço)) |
| O sensor de movimento | `motion`: a gravidade nos eixos da tela (`motion:read`) |
| Chamar a pessoa | `notify`, `notice_over` e `notice`: [a fila única](notices.pt-BR.md). `show`, que abre uma tela dele quando a pessoa está livre (`notices:show`) |
| Enquanto algo continua | `busy`: um agente trabalha ou uma resposta é esperada, então a tela do plugin [fica acesa](power.pt-BR.md) |
| Texto que vem de fora | `readable` (tira os caracteres que o gadget não sabe desenhar), `text_width` |
| Mais do que cabe | `scroll`, `scroll_end`, `scroll_rest`, `scroll_to`: uma parte que rola; `pages`: telas lado a lado |
| A cara do próprio core | `status` (hora, Wi-Fi, bateria), `ring` |
| Ouvir e falar | `listen` (`talk:answer`), `say`, `say_as`, `hush` (`voice:play`), `voice`: [abaixo](#ouvir-e-falar) |
| Pedir uma imagem nova | `redraw`; `redraw_rows` quando só algumas linhas mudaram, como numa animação: o resto não é desenhado, o que poupa bateria |
| O que fica parado enquanto as páginas deslizam | `fixed`; a barra de `status` já fica |
| Sons próprios | `play`, `sound_for`: [Sons](plugin-package.pt-BR.md#sons) |
| As permissões dele | `allowed` |
| Outros plugins | `provide`, `capability` |
| Outras | `random`, `log` (no console USB) |

As posições são em **unidades**, não em pixels: uma tela de 1,54" com 240 × 240 tem 240 delas, e o core as transforma nos
pixels de cada painel. O mesmo pacote roda em todas as placas com o mesmo chip.

Da biblioteca C, um plugin só pode chamar o que está em
[`plugin_lent.h`](../gadget/include/pockon/plugin_lent.h).

Sem a [permissão](plugin-package.pt-BR.md#permissões), uma função que precisa de uma devolve false e avisa no console.

## Falar com o serviço

`ask(data, len)` manda até 2048 bytes para a outra metade do plugin, no serviço do Pockon, e a resposta, de até 4096,
chega num `PK_EV_ANSWER`. Com `id` 0 é a resposta. Senão não deu certo, e `data` é o motivo, já no idioma da pessoa e
pronto para mostrar.

- O que os bytes querem dizer é assunto do plugin e da outra metade dele.
- Um pedido por vez no gadget inteiro: `false` quer dizer que outro está a caminho. Tente de novo com um timer.
- Usa a conexão e a tarefa da voz, então não gasta RAM interna própria; quem quer falar passa na frente.
- O plugin nunca vê o token do gadget.

Precisa de `messages:send`. A outra metade é a plataforma do plugin, que a pessoa conecta no painel, e que também pode
mandar primeiro: [Conectar uma plataforma](connecting-a-platform.pt-BR.md).

## Ouvir e falar

Depois de `listen(true)`, um dedo segurado na tela do plugin, ou o BOOT, abre o microfone. **Só o core abre e fecha**, e só enquanto a
pessoa segura: o plugin diz que quer ouvir e recebe as palavras, nunca o som. Deslizar o dedo para fora joga fora, como no Assistente.
`voice` conta como está indo, para o plugin desenhar: as barras, os segundos que faltam, quanto já foi falado.

`say_as` é o `say` feito por um dos que falam no plugin, cada um com a voz que a pessoa escolheu para ele
([Quem fala](connecting-a-platform.pt-BR.md#quem-fala)). `say` fala um texto na voz que a pessoa escolheu, até 1500 caracteres. Devolve false com o volume em zero, no silêncio ou enquanto a
pessoa fala: aí o texto na tela basta. Os dois usam a voz escolhida no painel; sem uma, só o texto aparece.

## Regras do código de plugin

O desempenho de hoje é o piso do projeto, e estas regras o mantêm.

1. **Só dentro dos eventos.** Nada de tarefas, nada de esperar. Para algo que se repete, use `timer`.
2. **Voltar rápido.** 33 ms para desenhar, 20 ms para o resto. Atrasado várias vezes, aparece como lento; depois de 3 s é
   desligado ([Plugins](plugins.pt-BR.md#quando-dá-errado)).
3. **Memória só por `alloc`.** A RAM interna é do core.
4. **Sem interrupções e sem gravar na flash.** O que ele guarda passa por `set`.
5. **O core decide quando dormir.** Um plugin não segura a tela acesa.
6. **Todo texto vem das traduções.** Nunca uma frase no código. Veja [Idiomas](languages.pt-BR.md).

## Capabilities

O que um plugin oferece aos outros: uma tabela de funções com um nome e uma versão.

```c
static const band_t band = {.heart_rate = read_heart_rate};
api->provide("band.heart_rate", 1, &band);                       // in PK_EV_START

const band_t *b = api->capability("band.heart_rate", 1);         // whenever it is needed
if (b) show(b->heart_rate());
```

`capability` devolve NULL quando ninguém oferece. Peça toda vez e nunca guarde a resposta: quem oferece pode ser
desligado. Os nomes são em minúsculas com um ponto. Uma tabela só cresce no fim; uma mudança que quebra leva uma versão
nova.

O core ainda não oferece nenhuma. A voz, os avisos e o resto do que ele faz virão por aqui conforme os plugins
precisarem.

## C e Rust

O exemplo é em C. Rust (`no_std`) foi medido no gadget com um rascunho anterior desta API
([Benchmarks](benchmarks.pt-BR.md)): 6,1 µs por evento, contra 5,8 em C. O `tools/plugin.py` por enquanto só compila C.
