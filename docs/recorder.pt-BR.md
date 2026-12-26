# Gravador

[English](recorder.md) · **Português**

O gadget grava uma conversa e o serviço escreve a ata: um título, um resumo, o que foi decidido e quem faz o quê. É do
próprio Pockon (decisão 13): não precisa de plataforma nem de plugin.

![As telas do gravador](../design/preview/recorder-round.png)

## No gadget

1. **Gravar › Começar**. A pessoa pode sair da tela, ou deixar ela apagar: uma marca vermelha no Início e na tela de
   bloqueio diz que ainda está gravando, e um toque nela volta para a gravação.
2. **Pausar** para o tempo e o microfone. **Parar** pergunta antes de terminar.
3. A ata chega como um aviso. **Ver** abre ela no gadget, e **Ouvir** lê em voz alta.
4. Na saída ele pergunta o que fazer com o áudio: **Guardar** ou **Só o texto**.

Enquanto grava, o gadget não faz clique nem som de aviso, não desliga sozinho e não instala atualização; o Assistente e
os plugins não recebem o microfone, e a tela diz por quê. Uma gravação tem até 2 horas.

Todos na sala devem saber que estão sendo gravados; em muitos lugares a lei exige isso.

## Sem internet

A gravação continua. O que o serviço ainda não recebeu espera na flash do gadget, também depois de reiniciar ou de uma
queda de energia, e vai sozinho quando a internet volta. A tela diz quantos minutos ainda cabem. Quando não cabe mais nada,
ele para, avisa e guarda o que tem.

Há 1 MB só dele (a partição `plugin`) e o que os plugins deixam livre em `storage`. Meio minuto ocupa 64 KB, então 1 MB são
uns 8 minutos, e uma `storage` vazia, mais uns 55. Um pacote nunca é tocado, e um instalado no meio desvia das gravações.

## No painel

**Gravações** lista todas, com a ata, o texto completo, o áudio enquanto existir, e como tentar de novo ou apagar. Lá se
escolhe o que fazer com o áudio: perguntar a cada vez (o padrão), nunca guardar ou sempre guardar. Perguntado e sem
resposta, ele é apagado depois de 7 dias. O texto fica até a pessoa apagar.

Precisa de uma conta de voz que ouça e de uma conta de modelo, escolhidas em **IA** ([Voz](voice.pt-BR.md)). O áudio vai
para a primeira e o texto para a segunda, e para mais ninguém.

## Como viaja

| Pedido | O que faz |
|---|---|
| `POST /api/device/rec?id=&seq=&at=&started=` | Um pedaço de até 30 s: pacotes Opus, cada um depois do tamanho dele em 2 bytes. O mesmo pedaço duas vezes não muda nada |
| `POST /api/device/rec/end?id=` | Acabou, e todos os pedaços foram enviados |
| `rec` em `POST /api/device/status` | A ata mais nova que não foi vista, e o que a pessoa fez com ela: `seen`, `again`, `keep`, `drop` |
| `POST /api/device/read?rec=` | A ata, falada |

- O áudio é Opus a 16 kbit/s, 24 kHz, mono: uns 2 KB por segundo, enviados a cada meio minuto, para o rádio descansar entre
  os pedaços.
- `409` e `410` dizem que a conta saiu do gadget ou que a gravação foi apagada no painel: o gadget para e esquece. Qualquer
  outra resposta é tentada de novo.
- Os pedaços viram texto conforme chegam, quatro por vez, então a ata fica pronta logo depois do fim.
- Um provedor ocupado é tentado de novo por cerca de uma hora. Depois disso o aviso diz o que deu errado, com **Tentar de
  novo**; o áudio fica até a ata existir.
- Um gadget que não diz nada por 12 horas não vai terminar a gravação: a ata é escrita com o que chegou.

## O que foi testado

- O núcleo do gravador no computador, com Opus de verdade: queda de energia em 40 momentos diferentes, sem internet, flash
  cheia, 2 horas, apagado no painel ([teste](../gadget/tests/test_rec.c)).
- O caminho todo no simulador de cada placa com o serviço de verdade, e substitutos para quem ouve e quem escreve.
- Na placa quadrada, em 25/12/2026, com as contas de voz e de modelo do próprio dono:

  | O quê | Medido |
  |---|---|
  | Som perdido, com internet, sem internet e enquanto uma gravação anterior é entregue | nenhum: 0 ms atrás do relógio em cada gravação de 40 a 75 s |
  | Uma parte de meio minuto | 51 a 52 KB, entregue em 1,0 a 2,3 s |
  | Apagar 4 KB da flash | 11 a 15 ms; o microfone aguenta 40 ms. Visto só com o gravador parado, quando ele prepara os lugares usados |
  | RAM interna enquanto grava | 74 KB livres; o menor valor, 39,8 KB, é da conexão, não do gravador |
  | Espaço sem internet, com um plugin instalado | 60 minutos, como diz a tela; não foi enchido na placa |
  | Corte de energia após um minuto sem internet | os dois meios minutos fechados foram entregues quando a internet voltou |

- Chiado não é fala. Uma sala vazia sai do microfone do gadget num nível constante, e um modelo que recebia só isso inventava
  palavras. Agora o serviço exige algo que se destaque da sala antes de mandar o som a alguém.
- **Ainda não:** a bateria, a placa redonda, e a ata de uma conversa longa entre várias pessoas.
- Um pacote instalado durante a gravação pode custar um instante de som. Com um plugin no lugar do Início, a marca vermelha
  aparece só na tela de bloqueio.
