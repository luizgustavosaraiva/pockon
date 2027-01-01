# Falar com o Assistente

[English](voice.md) · **Português**

Segure a tela, pergunte e solte: a resposta volta escrita e, se você quiser, falada. O gadget manda a voz para o **seu serviço
Pockon**, que transcreve o que você disse e responde.

## Ligar

No painel, em **IA**, adicione um modelo. É só o que falta: quem transcreve já vem pronto, no seu próprio servidor e sem
chave. O resto é opcional, e cada parte tem a sua conta, mesmo quando duas são do mesmo provedor:

| Parte | O que faz | Quem pode fazer |
|---|---|---|
| **Modelo**, necessário | pensa a resposta | um plano do Claude ou do ChatGPT ([planos de IA](ai-plans.pt-BR.md)), Anthropic, OpenAI, Gemini, DeepSeek, OpenCode, OpenCode Go, Command Code, OpenRouter, Groq, Mistral, xAI, Kimi, Z.ai, um servidor seu |
| **Transcrição**, necessária, já vem pronta | transforma o que você fala em texto | o seu servidor (TinyASR ou Parakeet), Gemini, OpenAI, ElevenLabs, Soniox, Groq, um servidor próprio de voz |
| **Voz**, opcional | lê a resposta em voz alta | Gemini, OpenAI, ElevenLabs, Soniox, um servidor próprio de voz |
| **Decisão** e **Busca**, opcionais | julga o que é seguro; procura na internet | veja [o cérebro](brain.pt-BR.md#configurar) |

Sem uma voz, a resposta vem por escrito. Uma chave guardada para a transcrição pode ser usada para a voz, e o contrário também, sem
digitar de novo. Salvar uma chave testa e já passa a usar. Os modelos vêm da lista do próprio
provedor, com busca; um nome que não está nela pode ser escrito. Groq, Mistral, xAI, Kimi, Z.ai e um servidor seu não têm
um modelo de costume: escolha um depois de colocar a chave. A Anthropic começa com o Claude Haiku 5.5, para responder
rápido.

### No seu próprio servidor

Dois modelos transcrevem sem chave e sem custo, e o áudio nunca sai do seu servidor:

| | **Leve: TinyASR** | **Precisa: Parakeet** |
|---|---|---|
| Chega | instalada, e em uso desde o começo | com um toque em **IA › Transcrição**: 672 MB, guardados no volume `data` |
| Idiomas | inglês, português, espanhol, italiano, francês, alemão | 25 da Europa |
| Palavras erradas, em 71 frases em português | 7,9% | 5,5% |
| Tempo para uma frase | cerca de 0,4 s | cerca de 2,5 s |
| Memória enquanto transcreve | cerca de 80 MB | cerca de 900 MB |

Nada fica na memória entre duas falas: o programa começa, escreve e termina. O Parakeet faz uma por vez, e as outras esperam. Ele pede 1,5 GB de
memória livre antes de vir; um download que caiu continua de onde parou, e cada arquivo é conferido. Dá para apagar na mesma tela.
Nenhum dos dois conhece o nome "Pockon", e a TinyASR pode errar nomes e valores. Medido em 31/12/2026 num computador com 4 linhas de execução; um
servidor pequeno demora mais.

### Com uma chave sua

**Quem ouve você.** Em **IA › Transcrição**, o modelo que transcreve é escolhido numa lista, como o que pensa. De costume: Gemini
`gemini-3.5-flash-lite`, OpenAI `gpt-transcribe`, ElevenLabs `scribe_v3`, Soniox `stt-async-v6`, Groq `whisper-large-v3-turbo`. A Groq também tem o
`whisper-large-v3`, que erra menos e custa mais. Ela cobra no mínimo 10 segundos por fala, e as vozes dela só falam inglês e árabe: outra
conta fala a resposta. Gemini, OpenAI, Soniox, Groq e um servidor seu recebem o nome "Pockon", que sem isso virava "Pokémon".

**Emoção.** Quando a Soniox fala, o Assistente pode pôr um sinal antes de algumas palavras, como `[warm]` ou `[sighs]`, e a voz
interpreta. Os sinais vêm de [uma lista fechada](../service/server/src/voice/feeling.ts), um ou dois por resposta, só onde as palavras
têm emoção. Eles vão só para a voz: a tela, a conversa guardada e as outras vozes nunca os recebem.

**A Soniox** ouve e fala com uma chave só, e lê horas e dinheiro direito em português. Começa com a voz Daniel; a lista inteira dela
está lá para escolher. Para ouvir, ela recebe um arquivo: o Pockon apaga lá o arquivo e o texto assim que tem a resposta.

**Esforço.** Cada modelo escolhido (quem responde, quem faz as tarefas rápidas e quem faz os trabalhos demorados) tem o seu
esforço: Desligado, Mínimo, Baixo, Médio, Alto, Extra alto ou Máximo. O painel mostra **só os níveis que aquele modelo tem**, lidos na
hora: OpenCode, OpenCode Go, OpenRouter e Anthropic informam na própria lista de modelos; para os outros vale o
[models.dev](https://models.dev), o catálogo aberto que o OpenCode mantém, lido uma vez por dia sem enviar nada do dono. Quando
ninguém informa, o painel oferece os níveis comuns e avisa. Em **Automático**, os modelos da Anthropic recebem pouco esforço, o DeepSeek
não pensa antes, e os outros usam o padrão do provedor. Mais esforço demora mais: o gadget só começa a falar depois.

- **OpenAI** responde pela API Responses: é nela que os modelos novos usam ferramentas e esforço juntos. Nada da conversa fica guardado lá
  (`store: false`).
- **OpenCode** usa o saldo do OpenCode Console. Os modelos gratuitos só respondem dentro do OpenCode.
- **OpenCode Go** é a assinatura, com endereço e limites próprios: uma chave do Go vai aqui, e não em OpenCode. Ela é
  [feita para agentes de código](https://opencode.ai/docs/go/), e o OpenCode vigia o uso fora do comum. O Pockon se
  identifica lá com o próprio nome.
- **Command Code** precisa de um plano com acesso pela API: o Go dele não tem.
- **Um servidor seu** é qualquer um com a API da OpenAI: `/chat/completions` para o modelo, `/audio/transcriptions` para a
  transcrição, com o nome do modelo escrito ao adicionar, e `/audio/speech` com `response_format: "pcm"` para a voz.

A chave entra e nunca sai: o painel mostra só os quatro últimos caracteres. O banco guarda ela cifrada com uma chave
feita do `BETTER_AUTH_SECRET`. **Se esse segredo mudar, as chaves precisam ser digitadas de novo.**

### Incluído para todos

Quem cuida do servidor pode deixar prontas a transcrição, a voz, a decisão e a busca para quem usa: uma família, uma equipe. A pessoa não
digita nenhuma chave, e o painel mostra essas partes em **Já incluído**. A única escolha é a voz: uma lista com todas as que o
provedor tem, com busca e para ouvir antes de escolher. Tudo fica nas configurações do serviço:

| Configuração | O que é |
|---|---|
| `INCLUDED_SPEAK`, `INCLUDED_HEAR`, `INCLUDED_DECIDE`, `INCLUDED_SEARCH` | o provedor: `soniox`, `gemini`, `openai`, `elevenlabs`, `custom`… `INCLUDED_HEAR=local` é a transcrição do próprio servidor, e `INCLUDED_SEARCH=public` as buscas públicas: nenhuma das duas pede chave. Vazio: cada pessoa adiciona a sua, como acima |
| o mesmo nome com `_KEY` | a chave. Quando um provedor ouve e fala, basta uma das duas |
| o mesmo nome com `_MODEL`, `INCLUDED_SPEAK_VOICE` | outro modelo, ou outra voz para começar |
| o mesmo nome com `_URL` | o endereço, com `custom` |
| `INCLUDED_SPEAK_HOURS` | horas de voz de cada conta por mês. Vazio ou 0: sem limite |

**Trocar de provedor** é mudar essas configurações e iniciar o serviço de novo. A tela não muda: ela mostra as vozes do novo, que começa
com a voz de costume dele. A voz que a pessoa tinha escolhido fica esperando, caso o primeiro provedor volte. Uma configuração errada impede o
serviço de iniciar, com uma frase que diz qual é.

Só conta no mês a voz que é feita, a partir do dia 1º em UTC: ouvir uma resposta de novo e ouvir uma voz da lista não contam. Uma resposta que
começou em voz alta vai até o fim. Depois do limite, as respostas vêm por escrito, e o gadget diz por quê. As chaves ficam nas
configurações do servidor: nenhuma resposta do serviço as traz.

## No gadget

- **Segure a tela** no Assistente. Na placa com PLUS e BOOT, **segure o BOOT** em qualquer tela.
- **Solte** para enviar. Para cancelar, **deslize o dedo para longe** antes de soltar, ou aperte o outro botão: nada é
  enviado.
- Ele ouve por até 60 segundos e conta os 10 últimos.
- A resposta rola junto com a voz. Arraste para ler no seu ritmo. Segure de novo para falar mais: é
  [uma conversa só](brain.pt-BR.md) em todos os seus gadgets, e ela fica guardada.
- Sair da tela para a voz. Com o volume em zero a resposta vem só escrita, e nenhuma voz é cobrada.
- Um aviso que chega durante a conversa espera ela acabar.

Quando falta algo, a tela diz o quê e como resolver: sem internet, sem conta, sem chave, sem crédito, chave recusada,
nada ouvido. Se só a voz falhar, a resposta fica na tela com o motivo embaixo.

## O codec

**Opus, 24 kHz, mono, 24 kbit/s, de ponta a ponta**: cerca de 2,5 KB por segundo. O Charm usava o mesmo codec e os
mesmos bits, mas a 16 kHz, o que joga fora tudo acima de 8 kHz: era isso que o fazia soar como telefone. A 24 kHz a
parte alta da voz chega, e o arquivo tem o mesmo tamanho.

13,2 segundos de fala, e quantos dB cada faixa fica longe do original (menor é melhor):

| Codec | Tamanho | 0–4 kHz | 4–7 kHz | 7–11 kHz |
|---|---|---|---|---|
| Opus 24k a 16 kHz (o Charm) | 32,3 KB | 1,5 | 4,1 | **20,3** |
| **Opus 24k a 24 kHz (Pockon)** | **31,9 KB** | 2,1 | 4,5 | **5,4** |
| Opus 16k a 24 kHz | 21,7 KB | | | 6,6 |
| Opus 32k a 24 kHz | 42,7 KB | | | 4,5 |
| AAC 24k | 34,5 KB | 3,1 | 6,2 | 9,6 |
| MP3 24k | 38,9 KB | 2,8 | 19,9 | 38,1 |
| Speex 16 kHz | 36 KB | 2,1 | 4,1 | 26,2 |
| ADPCM | 155 KB | | | |

Nada fora do Opus chegou perto nesse tamanho. Rode de novo com [`bench/voice`](../bench/voice/). A voz é comprimida uma
vez só, no serviço, a partir do que o provedor manda a 24 kHz: nenhuma etapa no meio muda a taxa.

## Como funciona

Um pedido só leva a conversa inteira, então a primeira frase toca enquanto o resto ainda é escrito. A voz é pedida uma
frase inteira por vez, para nenhuma perder o sentido, e a próxima é pedida assim que esta começa a chegar (menos num
servidor próprio, que faz uma de cada vez). Com a Soniox de verdade, em 31/12/2026, quatro respostas de 12 a 17 segundos:

| | Uma depois da outra | A próxima adiantada |
|---|---|---|
| Primeiro som depois que a resposta começa a ser escrita | 0,5 a 0,8 s | 0,5 a 0,9 s |
| Uma resposta de 16 s chega inteira ao lado do gadget em | 13 s | 8,7 s |
| Enviado por segundo de voz, com as palavras | 2,7 KB | 2,7 KB |
| Respostas sem corte num 3G que para de 0,5 a 2 s de vez em quando (calculado) | 58% | 90% |
| O mesmo a 80 kbit/s, parando de 0,8 a 3 s (calculado) | 21% | 58% |

As duas últimas linhas passam os pacotes medidos por uma rede inventada: nenhum gadget esteve numa rede de verdade assim.
A Soniox também aceita o texto enquanto ele é escrito, numa conexão aberta. Em dez tentativas de cada jeito, o primeiro som
veio mais tarde: 0,84 s contra 0,80 s com um modelo rápido, e 1,48 s contra 1,04 s com um lento.


`POST /api/device/talk`, com o token do gadget. `?voice=0` pede a resposta só por escrito, e `?hands=1` diz que
este gadget faz [o que o cérebro pede](brain.pt-BR.md#no-gadget). `POST /api/device/read?id=<aviso>` não manda nada para cima e traz o
resultado inteiro de um trabalho do mesmo jeito, para os avisos que dizem `whole`; `?turn=<id>` faz isso com uma conversa de
antes. `?steps=1` diz que este gadget mostra o que está sendo feito.

| Sentido | Formato |
|---|---|
| Sobe, enquanto a pessoa fala | `[tamanho, 2 bytes][pacote Opus de 20 ms]`, repetido |
| Desce | `[tipo, 1 byte][tamanho, 2 bytes][conteúdo]`, repetido |

| Tipo | Conteúdo |
|---|---|
| `h` | o que foi ouvido, ou o título do que é lido |
| `t` | uma frase da resposta |
| `d` | o que está sendo feito agora, um tab, e em qual serviço; só com `?steps=1` |
| `s` | a voz começa a frase *n* (um byte, a partir de 0) |
| `a` | um pacote Opus da voz, 40 ms |
| `v` | uma linha embaixo da resposta: por que não há voz (ela segue por escrito), ou onde está o resto |
| `f` | por que falhou |
| `e` | o fim; sem ele a resposta foi cortada |

Os tamanhos são big endian. O gadget ignora os tipos que não conhece. `voice`, na resposta de `POST
/api/device/status`, diz se o dono já configurou tudo, e `talks`, no pedido, é o que o gadget sabe disso, para uma
mudança que ele perdeu ser avisada na hora.

No core é o [`talk.c`](../gadget/src/talk.c): uma tarefa para o áudio e uma para a rede, criadas na primeira conversa.
Cada placa traz o microfone, o alto-falante e a conexão ([`port.h`](../gadget/include/pockon/port.h)).

## Ouvir de novo

A voz de cada frase inteira fica no serviço por 7 dias, comprimida como o gadget recebeu. Ouvir de novo uma resposta, um
aviso ou as palavras de um plugin não pede nada a nenhum provedor: não custa nada e começa na hora. Se a pessoa parou no
meio, só são pedidas as frases que ainda não foram feitas.

- É de cada conta, no máximo 50 MB (umas cinco horas); as mais antigas saem primeiro.
- Outra voz, outro modelo ou outro idioma faz a voz de novo.
- As palavras não ficam junto, só um resumo criptográfico delas.
- Apagar algo que foi dito, um trabalho, uma nota ou uma gravação, ou desconectar um plugin, apaga toda a voz guardada
  daquela conta: não se sabe de onde veio cada frase.

Fica no banco de dados do próprio serviço, então também está num backup dele.

## Medido nas placas

Waveshare 1.54" e AMOLED 1.75C, em 2026-12-21:

| | |
|---|---|
| Comprimir 20 ms de voz | 10 a 12 ms de processador (Opus em **ponto fixo**; em ponto flutuante levava 30 ms e perdia um terço da voz) |
| Tocar 40 ms de voz | 6,7 ms |
| RAM interna livre, conectado ao Wi-Fi | 89,0 KB e 117,9 KB (90,0 e 112,1 antes da voz) |
| RAM interna livre durante uma conversa por HTTPS | 70 KB e 95 KB no pior momento |
| Conexão segura | 2,4 a 3,5 s na primeira vez, enquanto a pessoa fala; cerca de 50 ms depois numa rede boa, com a sessão TLS guardada |
| Microfone numa sala em silêncio | −62 dB |

As duas placas tocaram uma frase e se ouviram pelo ar: o texto reconhecido foi o mesmo, palavra por palavra, e a voz
acima de 7 kHz estava lá, 23 dB ou mais sobre o ruído.

Todos os provedores foram testados com substitutos que conferem cada pedido e respondem no formato de cada um. Só a
Soniox também foi usada com uma chave de verdade, num computador (31/12/2026): o primeiro som veio em 0,5 a 0,9 s, e o que foi
dito em 1,5 a 2,5 s. O reconhecimento e a voz reais dos testes rodaram num servidor próprio.

## Experimentar sem um gadget

O [simulador](../sim/) usa o microfone e as caixas do computador: segure o mouse na tela do Assistente.
