# Plugins

[English](plugins.md) · **Português**

Um plugin dá algo novo ao gadget sem um firmware novo: ele mora numa parte só dele da flash, e o core o carrega quando o
gadget liga. Esta página diz como isso funciona hoje. Para fazer um, veja [Criar um plugin](creating-a-plugin.pt-BR.md).

## Para quem usa

- Um plugin instalado é mais um app, junto dos outros.
- **Ajustes › Plugins** lista todos. Cada um tem a versão, **Desligar** e **Remover** (que também apaga o que ele
  guardou).
- Um que trava ou quebra é desligado sozinho: o gadget reinicia e a tela dele diz o que houve e o que fazer. O resto do
  gadget segue.
- Uma atualização de firmware nunca mexe nos plugins, e instalar um plugin nunca mexe no firmware.

Cabem até 8, em 6,9 MB. Por enquanto um plugin é instalado por USB, de um computador (abaixo).

## Instalar

Com o gadget no cabo e o [ESP-IDF](creating-a-plugin.pt-BR.md#1-do-que-você-precisa) no computador:

```sh
. $IDF_PATH/export.sh
python tools/plugin.py install -p /dev/ttyACM0 dice.pockon
python tools/plugin.py list -p /dev/ttyACM0
```

Só a área dos plugins é gravada, e o gadget reinicia. Instalar um com o mesmo id toma o lugar da versão anterior, que só
sai depois que a nova está inteira. O que ele tinha guardado fica.

> **Um plugin é código nativo, e a assinatura dele ainda não é conferida.** Instale só o que você fez ou em que confia:
> ele pode tudo o que o firmware pode.

## Como ele é carregado

1. O core mapeia a área dos plugins (`storage` em [`partitions.csv`](../bench/ui/partitions.csv)) e procura os pacotes
   nela. Textos, ícones e arquivos são lidos ali mesmo, na flash: não gastam memória.
2. Um pacote que não confere não é carregado, e a tela dele diz por quê: danificado (CRC-32), feito para outro chip ou
   para uma versão mais nova do core.
3. O [ELF loader](https://components.espressif.com/components/espressif/elf_loader) da Espressif põe o código na memória
   externa (PSRAM). Ele só consegue chamar o que o core empresta: a [API](core-api.pt-BR.md) e algumas funções da
   biblioteca C. O `tools/plugin.py` recusa um que precise de qualquer outra.
4. Cada plugin recebe `PK_EV_START`.

Enquanto um firmware novo está em teste ([atualizações](updates.pt-BR.md)), os plugins esperam até ele ser mantido, um
minuto no máximo: um plugin ruim não pode parecer um firmware ruim.

## Quando dá errado

O código dos plugins roda numa tarefa só dele, enquanto a da tela espera.

| O que acontece | O que o core faz |
|---|---|
| Um evento passa de 3 s | Marca como travado e reinicia. Ele começa desligado, e a tela dele diz isso. |
| O código quebra (um endereço errado, por exemplo) | O chip reinicia. Uma marca numa memória que sobrevive a isso diz de quem era o código: ele começa desligado, e a tela dele diz isso. |
| Eventos atrasados 5 vezes (33 ms para desenhar, 20 ms os outros) | A tela dele em Ajustes diz que está lento. Ele segue. |
| Pede mais memória do que o manifesto diz | `alloc` devolve NULL. |

Isso protege o gadget de erros, não de maldade: um plugin que escreve numa memória que não é dele ainda pode estragar
outra coisa antes que alguém veja.

## Quanto custa

Medido com o dado de exemplo (2,5 KB) carregado, em 2026-12-22:

| | Quadrada de 1,54" | Redonda de 1,75" |
|---|---|---|
| RAM interna livre depois do Wi-Fi | 87,7 KB (89,0 sem plugins) | 116,6 KB (117,9) |
| Tempo para pôr o dado na memória e começar | menos de 5 ms | menos de 5 ms |
| Quadro do Início | 12,9 ms | 18,9 ms |

O código, os dados dele e a pilha da tarefa ficam todos na PSRAM.

## No simulador

O mesmo código roda lá, compilado para o computador:

```sh
python tools/plugin.py build plugins/dice --chip host
python tools/plugin.py install -s <pasta do estado> plugins/dice/build/dice-host.pockon
```

O `sim/test.ts` abre o dado, trava e quebra [um plugin feito para isso](../gadget/tests/trouble), liga de novo e remove,
em todas as placas.

## O que ainda não tem

- Instalar por Wi-Fi, pelo painel.
- Pacotes assinados, e um modo desenvolvedor para os seus próprios.
- Uma outra metade no serviço para plugins feitos fora deste repositório.
- Trocar a tela de Início, os avisos ou o Assistente.
