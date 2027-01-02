# Plugins

[English](plugins.md) · **Português**

Um plugin dá algo novo ao gadget sem um firmware novo: ele mora numa parte só dele da flash, e o core o carrega quando a
pessoa o abre. Esta página diz como isso funciona hoje. Para fazer um, veja [Criar um plugin](creating-a-plugin.pt-BR.md).

## Para quem usa

- Um plugin novo **pergunta antes de rodar**: o gadget mostra quem assinou e o que ele quer usar. Recusado, vai embora.
- Permitido, é mais um app, junto dos outros.
- **Ajustes › Plugins** lista todos. Cada um tem uma chave de ligar, o que ele pode usar, e **Remover** (que também apaga o
  que ele guardou). O que pode ser a tela inicial ou tem ajustes próprios ganha uma linha para cada coisa.
- **Ajustes › Memória** mostra quanto está em uso e livre: a flash dos plugins, a memória dos apps e a do sistema.
- Um que trava ou quebra é desligado sozinho: o gadget reinicia e a tela dele diz o que houve e o que fazer. O resto do
  gadget segue.
- Uma atualização de firmware nunca mexe nos plugins, e instalar um plugin nunca mexe no firmware.

Cabem quantos couberem em 6,9 MB.

## Instalar pelo painel

**Plugins**, no painel, tem os que vêm com o Pockon e aceita um arquivo (`.pockon`) seu. Instalar mostra quem assinou e o que
ele quer usar; depois de **Permitir e instalar**, o gadget baixa pelo Wi-Fi, em cerca de um segundo se estiver ligado.

- **Assinado pelo projeto:** aceitar no painel basta; o gadget não pergunta de novo.
- **Sem assinatura:** o gadget também pergunta, na tela dele, e diz que o Pockon não o revisou. Quem entrar numa conta não pode conseguir rodar
  código dele num gadget.
- Um gadget desligado faz isso quando voltar. Cada um mostra no painel o que tem, quanto espaço sobra e por que algo não deu
  certo, nas palavras do gadget.
- **Enquanto ele chega**, o ícone dele entre os apps fica escuro, com quanto já veio por cima, e não abre; um toque diz isso. Um
  plugin novo já aparece desde o começo, mas só ganha a própria figura no fim.
- **Quando não dá certo**, um aviso diz por quê, e a versão anterior continua. Se ela precisou sair para dar espaço, o aviso diz.
- **Remover** também funciona por lá.

Funciona assim ([as chamadas](service.pt-BR.md#plugins)):

1. O pedido do painel vai na próxima resposta de estado do gadget: o tamanho e o SHA-256 do pacote.
2. O gadget acha o espaço antes de baixar. A versão nova vai ao lado da anterior; só quando as duas não cabem é que a
   anterior sai antes.
3. Ele baixa do serviço com o próprio token, direto na flash, e confere o SHA-256 e cada parte do pacote. A cabeça é gravada
   por último: se cortar no meio, nada é instalado, e ele tenta de novo.
4. Ele diz como foi, e quais plugins tem agora.

Um gadget que reinicia antes do passo 4 recebe o mesmo pedido de novo. Ele conta essas vezes e, depois de três, para de tentar e
avisa a pessoa e o painel; pedida de novo por lá, a instalação começa do zero.

O serviço lê a cabeça, os textos e o ícone de um pacote. Nunca roda o que está dentro.

## Instalar por USB

Para quem faz um plugin, ou para um gadget sem internet. Com o gadget no cabo e o [ESP-IDF](creating-a-plugin.pt-BR.md#1-do-que-você-precisa) no computador:

```sh
. $IDF_PATH/export.sh
python tools/plugin.py install -p /dev/ttyACM0 dice.pockon
python tools/plugin.py list -p /dev/ttyACM0
```

Só a área dos plugins é gravada, e o gadget reinicia. Instalar um com o mesmo id toma o lugar da versão anterior, que só
sai depois que a nova está inteira. O que ele tinha guardado fica.

> **Um plugin é código nativo.** As permissões seguram plugins honestos e enganos; um feito para o mal poderia
> contorná-las. É para isso que existe a [assinatura](plugin-package.pt-BR.md#assinatura): permita um sem ela só quando
> você fez ou confia em quem fez.

## Como ele é carregado

1. O core mapeia a área dos plugins (`storage` em [`partitions.csv`](../bench/ui/partitions.csv)) e procura os pacotes
   nela. Textos, ícones e arquivos são lidos ali mesmo, na flash: não gastam memória.
2. Um pacote que não confere não é carregado, e a tela dele diz por quê: danificado (CRC-32), feito para outro chip ou
   para uma versão mais nova do core.
3. O [ELF loader](https://components.espressif.com/components/espressif/elf_loader) da Espressif põe o código na memória
   externa (PSRAM). Ele só consegue chamar o que o core empresta: a [API](core-api.pt-BR.md) e algumas funções da
   biblioteca C. O `tools/plugin.py` recusa um que precise de qualquer outra, ou com um endereço que o carregador não consegue pôr no lugar.
   Isso acontece **quando o plugin é aberto**, e a memória é devolvida logo depois que a última tela dele fecha. Só ficam o
   escolhido como Início e os que têm `background:run`. Assim, a quantidade instalada não custa RAM.
4. Ele recebe `PK_EV_START`, e `PK_EV_STOP` antes de sair.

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

Medido com o dado de exemplo (2,5 KB) carregado, quando todo plugin ainda carregava no início,, em 2026-12-22:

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

O `sim/test.ts` permite dois plugins e recusa um terceiro, abre o dado, trava e quebra [um plugin feito para isso](../gadget/tests/trouble), liga de novo e remove,
em todas as placas.

## O que ainda não tem

- Um mapa das mensagens de uma plataforma para as do plugin: hoje a plataforma manda no formato do plugin
  ([Conectar uma plataforma](connecting-a-platform.pt-BR.md)).
- Responder no lugar do Assistente, e trocar os sons, o acesso rápido ou a tela de bloqueio.
