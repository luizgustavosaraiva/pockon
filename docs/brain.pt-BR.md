# O cérebro

[English](brain.md) · **Português**

O agente do próprio Pockon: quem responde no Assistente. Decisões 81 a 95. **As quatro etapas estão feitas, no serviço,
no painel e no gadget**, e testadas com substitutos: nenhuma chave de verdade foi usada ainda.

## As regras

1. **Um agente por conta, em todos os gadgets dela.** O que é dito em um os outros sabem: a mesma conversa e a mesma
   memória. O gadget é de onde ele fala, não quem ele é.
2. **Ele mora no serviço do Pockon** e pensa com a conta de modelo do dono. Nenhuma outra plataforma é necessária.
3. **Ele é geral.** Outras plataformas, o agentes.chat inclusive, vêm como plugins e são opcionais.
4. **Um canal, não um espelho.** O que foi perguntado num gadget é respondido nele. Um lembrete ou um aviso chega aos
   gadgets da conta, como os avisos de hoje.
5. **Tudo aparece.** A pessoa vê o que ele lembra, o que está fazendo e por que algo falhou, e pode apagar.

## O que ele faz

| Parte | O que é | Etapa |
|---|---|---|
| Conversa que dura | Guardada no banco, dividida entre os gadgets e o painel, e ainda lá depois de reiniciar. As partes antigas viram um resumo | 1, feita |
| Memória | Fatos, preferências, regras, decisões, lições e jeitos de fazer. A nova toma o lugar da antiga, que fica no histórico | 1, feita |
| Aprender | Depois da conversa ele separa o que vale guardar; o que se repete vira instrução ou habilidade | 1, feita |
| O **Cérebro** no painel | Conversa, memória, habilidades, agenda, placar e ajustes: tudo para ver, corrigir e apagar | 1, feita |
| Cartões | Ele manda um aviso, ou pede para a pessoa escolher, nos cartões que já existem ([API](api.pt-BR.md)) | 2, feita |
| Lembretes e rotinas | "Me lembra às cinco", ou algo a fazer na hora: "de segunda a sexta às oito, as notícias", "a cada duas horas", "só me avisa se mudar" ([abaixo](#rotinas-listas-e-notas)) | 2, feita |
| Listas e notas | "Põe leite na lista do mercado", "anota que a chave ficou com o porteiro" ([abaixo](#rotinas-listas-e-notas)) | 5, feita |
| Trabalhos demorados | Ele avisa na hora e trabalha sem ninguém esperando; o resultado chega num cartão | 2, feita |
| A internet, para ler | Uma busca, sem precisar de chave, e páginas públicas | 2, feita |
| O gadget | Timer, volume, brilho, abrir um app; o trabalho na tela, com um botão para parar; avisos sem som | 3, feita |
| Ferramentas de fora | O dono conecta servidores MCP, e tudo o que muda algo fora pede um sim num cartão | 4, feito |

## Configurar

No **IA** do painel. Só a primeira conta é necessária para escrever para ele, e as duas primeiras para falar no gadget:

| Conta | Para quê | Provedores | Sem ela |
|---|---|---|---|
| Modelo | pensa. Um modelo rápido pode fazer as tarefas rápidas, e outro os trabalhos demorados | [os 14 da conversa](voice.pt-BR.md#ligar) | nada responde |
| Voz | ouve e fala | [os mesmos](voice.pt-BR.md#ligar) | só por escrito, no painel |
| Decisão | julga, numa fração de segundo | OpenCode Go, TypeSafe, OpenRouter, Cloudflare, Gemini, OpenAI, um servidor seu | veja abaixo |
| Busca | acha coisas na internet | Brave, Tavily, Exa, Firecrawl, o seu SearXNG | os buscadores abertos respondem, sem chave |

- **Buscar sem chave.** Parallel, Firecrawl e Exa mantêm, cada um, um servidor MCP que qualquer um pode usar, com um limite que não
  divulgam. Eles são consultados nessa ordem, até um responder; o que recusa descansa 10 minutos. Só o texto da busca vai para eles.
  Uma conta sua é consultada primeiro e, se falhar, eles respondem e o assistente avisa. Com o **seu SearXNG**, o texto da busca nunca
  vai para outro lugar, nem quando ele falha.
- **Cloudflare** pede também o número da conta.
- **Um servidor de decisão seu** fala o formato System One da TypeSafe, no endereço exato que você escrever.
- **SearXNG** precisa aceitar programas: acrescente `json` em `search.formats`, no `settings.yml` dele.

**O que a conta de decisão muda.** Com ela, uma pergunta simples vai para o modelo rápido, só as memórias que ajudam entram na
resposta, e uma memória nova é comparada pelo significado com as que já existem. Sem ela, o modelo rápido confere as respostas e uma
**regra fixa** compara as memórias: mesmo tipo e assunto com 80% das mesmas palavras, e os mesmos números, é a mesma; outras
palavras, uma mais nova. Nos nossos 18 casos a regra acertou 13 e trocou a memória errada em 3, como a alergia do filho no lugar da
alergia da filha. O que foi trocado fica no histórico, e o que ele aprende por trás nunca troca o que a pessoa disse. Uma decisão
nunca dá permissão para nada.

## Uma resposta, passo a passo

1. O que entra: as instruções, as regras e preferências, o que está fixado, as memórias e habilidades que têm a ver com as
   palavras, a conversa da última hora e o resumo do resto. Cada parte tem um tamanho fixo.
2. Com uma conta de decisão, até 600 ms para escolher o modelo e deixar de fora memórias que não ajudam. Passou disso, segue sem ela.
3. O modelo responde e usa as ferramentas, até 5 rodadas numa conversa e 16 num trabalho. Quando uma demora, ele diz "um momento".
4. **Honestidade.** Se ele diz que guardou, marcou ou mandou algo e nenhuma ferramenta fez isso, a resposta é conferida e corrigida.
5. A fala é guardada com o que usou, quanto demorou e quais memórias ajudaram. O painel mostra embaixo de cada resposta.

Neste computador, com um substituto do modelo, 10.000 memórias e 10.000 falas: 28 ms a mais numa resposta. O resto é o provedor.

## Como a memória funciona

- **De onde veio.** Cada memória guarda as palavras da própria pessoa e o dia. O que veio de uma página nunca é tomado como dito
  pela pessoa: espera um "está certo" no painel, ou sai depois de 14 dias sem uso.
- **Como acha.** A busca por palavras do próprio Postgres, sem acentos e com os sinônimos que o modelo conhece. A busca por significado
  precisa de outro tipo de chave, então fica para depois, e só se fizer falta.
- **Contradições.** "Agora eu moro em Recife" toma o lugar de "mora em Natal"; a antiga fica no histórico. Quando ele não tem certeza, ou
  aprendeu sozinho, as duas ficam e o painel pergunta qual vale.
- **O que enfraquece.** O que ele descobriu sozinho perde peso sem uso e é arquivado depois de 30 dias. O que a pessoa disse nunca enfraquece.
- **Nunca guarda:** senhas, chaves e números de cartão, peça quem pedir.
- **Esquecer por voz** tira de uso na hora e apaga de vez 7 dias depois, porque uma voz pode ser mal ouvida. **Apagar no painel** é na hora:
  o histórico, as falas de onde veio e o resumo que pode contar aquilo também saem.

## Como ele aprende

Dois minutos depois das últimas palavras, até 20 vezes por dia, o modelo rápido lê a conversa e propõe. **Quem decide é o código:** cada coisa
precisa apontar as palavras de onde veio. E o que se repete muda de lugar:

| O quê | Quando | Vira |
|---|---|---|
| Uma preferência dita de novo em outra conversa | o painel pergunta | uma instrução, se a pessoa disser sim |
| Um jeito de fazer que deu certo | 3 pontos, em mais de uma conversa (cada vez vale 1, uma boa resposta 2), nenhuma corrigida | uma habilidade |
| Uma habilidade aprendida que ninguém usou em 30 dias | sozinha | arquivada; um toque traz de volta |

Uma habilidade travada, ou escrita pela pessoa, ele nunca muda. Toda mudança numa habilidade pode ser desfeita.

## Falar primeiro

Ele pode marcar lembretes por conta própria do que ouviu, e eles aparecem na agenda. Só o **som** tem limite: 3 avisos dele por dia,
nenhum das 22h às 8h. Passando disso, chegam em silêncio. O que a pessoa pediu sempre toca. O resumo do dia começa desligado. Tudo isso
fica em **Ajustes**. O firmware até a 0.3.4 não conhece cartões silenciosos: ele toca em todos.

### Levar as coisas até o fim

Ele sabe o que tem à mão (as ferramentas, os serviços ligados, as habilidades, a memória, a internet) e procura ali antes de dizer que não
consegue. O que foi pedido vai até o último passo: se a pessoa pede um e-mail para alguém, ele escreve, confere e chama o serviço de
e-mail, e o cartão mostra o texto inteiro e pede o sim. Quando há um próximo passo claro que ninguém pediu, ele oferece (decisão 139):

- **Na conversa**, em uma pergunta curta, e espera. Ficar sem resposta não é um sim.
- **Depois de um trabalho**, em um segundo cartão com exatamente o que ele faria. Só um toque em **Fazer** começa; o cartão espera 10
  minutos, e o som dele conta como um dos avisos próprios. O que não foi aceito não é oferecido de novo por 7 dias.
- Um de cada vez, e nenhum quando nada vem depois. Em **Ajustes** dá para desligar as ideias próprias. O resumo do dia também olha os
  serviços ligados que só leem, e pode oferecer um passo.

## Rotinas, listas e notas

Tudo é criado falando ou no painel, e aparece nos dois e no gadget, no app **Meu dia**.

- **Quando:** uma vez, todo dia, de segunda a sexta, em dias escolhidos, toda semana ou todo mês, em um ou mais horários por dia, ou de
  tantos em tantos minutos (15 no mínimo) entre duas horas. Até 20 rotinas e 100 lembretes.
- **Um lembrete diz, uma rotina faz.** O que uma rotina tem a fazer é feito como um trabalho demorado, com as mesmas ferramentas, e o
  resultado chega num cartão. Com **só o que for novidade** ela compara com o que disse por último e fica quieta se nada mudou.
- **Pausar, rodar já, mudar ou apagar,** por voz, pela API do painel ou no gadget. A que falha cinco vezes seguidas se pausa e diz por quê.
- **"Me avise"**, numa resposta que veio da internet, pergunta o mesmo todo dia naquela hora e só fala quando a resposta é outra.
- **Listas** têm até 100 itens cada, 20 listas; **notas**, até 500, de 1000 letras. O que é apagado pode voltar por 7 dias.

O gadget recebe os 12 mais próximos da agenda, 8 listas com 24 itens cada e as 10 notas mais novas; o serviço do painel tem todos.
Um toque ali aparece na hora e é contado ao serviço na hora, mesmo enquanto o gadget espera novidades.

## No gadget

- **Ele faz o que é pedido:** "timer de dez minutos", "volume em trinta", "abre o cronômetro". O gadget faz, mostra e avisa o serviço, e só
  então o modelo diz que está feito. Sem notícia do gadget em 6 segundos, ele diz que não conseguiu confirmar. O mesmo pedido nunca é feito
  duas vezes. Um app abre quando a resposta acaba; um toque antes disso desiste dele.
- **Um trabalho demorado aparece** no Início e no Assistente do gadget em que foi pedido, nunca nos outros. Um toque abre: o que ele está
  fazendo, os dois últimos passos que terminou, e **Parar**. Ele sai da tela na hora, e o serviço fica sabendo na hora.
- **Cada passo diz o que é**, na conversa e no trabalho: "Buscando os domínios", e embaixo o serviço, "Cloudflare". O modelo escreve essa
  frase junto com a chamada, e ela nunca é mandada ao serviço chamado. Sem ela, o gadget mostra uma frase nossa para o tipo de ferramenta.
- **O resultado** chega num cartão com **Ouvir**: o gadget lê ele inteiro, até cerca de 1200 letras, e o resto fica no **Cérebro** do painel.
  Segurar a tela depois continua a conversa. Com o Assistente na tela não há cartão: a resposta chega ali mesmo e é lida, cinco segundos
  depois de outra que tenha acabado de terminar.
- **As dez últimas conversas** ficam a um arrasto para a esquerda do Assistente, pergunta e resposta. Um toque abre uma, para ouvir ou
  apagar. O gadget recebe cerca de 600 letras de cada resposta; ela inteira é lida por voz e fica no painel.
- **Um cartão silencioso** não toca nem acende a tela: ele está lá quando a pessoa olhar. O que pede uma escolha sempre toca.

O gadget diz o que sabe fazer, então nada é pedido a um firmware antigo que não conheça ([Voz](voice.pt-BR.md#como-funciona)).

## O que ele lê fora

Só páginas públicas, por http ou https: um endereço de dentro de casa, ou vizinho do servidor, é recusado, também depois de um
redirecionamento e pelo endereço que o nome realmente tem. O que é lido vai marcado para o modelo como palavras de outra pessoa.

## Serviços

E-mail, agenda, tarefas, notas: qualquer serviço que tenha um servidor MCP na internet. Em **Cérebro › Serviços**, o dono digita um nome
ou cola um endereço. Se o serviço tem login, a página dele abre e a pessoa permite lá; se não tem, ele pede uma chave.

**Os prontos.** A página lista 18 serviços que conectam com um botão, como Notion, Linear, Todoist e Stripe. É só uma lista de endereços
(`service/web/src/lib/ready-services.ts`): o serviço fala com eles como com qualquer outro. Um só entra depois que o Pockon chegou à página
de login dele sem cliente registrado à mão. Gmail, Google Agenda, Drive e Slack exigem um aplicativo registrado em nome do Pockon, então por
enquanto o caminho é o Zapier ou o Composio. Dropbox e Figma anunciam que qualquer um pode se registrar, mas só aceitam parceiros.

**Quem recebe as palavras.** O nome é procurado no [registro público de MCP](https://registry.modelcontextprotocol.io), onde qualquer um
publica com qualquer nome. Por isso a lista mostra quem publicou cada um, e o selo só vai para o site que tem o nome procurado.

**O que ele pode fazer sozinho.** Cada ação tem uma de três regras, que se muda no painel a qualquer hora:

| Regra | O que acontece | Começa aqui |
|---|---|---|
| Sem pedir | ele faz direto | o que só lê: o serviço diz, ou o modelo de decisão, quando há um |
| Pede o seu sim | um cartão mostra exatamente o que vai ser enviado, e nada vai sem um sim | todo o resto, também quando ninguém sabe dizer |
| Não usa | o modelo nem sabe que ela existe | |

- **O sim vale para aquele pedido, como está escrito.** O que foi aprovado é o que vai, e nunca é enviado duas vezes, nem quando o serviço
  reinicia no meio: aí ele diz que pode ter sido feito ou não. Sem resposta em 4 minutos, é um não.
- **O gadget fica livre enquanto espera.** O cartão está no gadget e no painel, e vale a primeira resposta. O que não cabe na tela pequena
  avisa, e está inteiro no painel.
- **Quando o serviço muda uma ação** que estava livre, ela volta a pedir.
- **Um endereço que ninguém deu.** Depois de ler algo de fora, uma ação livre que levaria um endereço que a pessoa nunca citou pergunta
  antes: uma página ou um e-mail pode estar tentando mandar os dados dela para algum lugar.
- **O que um serviço responde** vai marcado para o modelo como palavras de outra pessoa, igual a uma página.
- **Muitas ações:** com mais de 20, o modelo procura as que precisa, e a resposta não fica mais lenta.
- **Chaves e logins** ficam cifrados, e só vão para o serviço a que pertencem. Desconectar apaga.

**Limites.** Até 200 ações por serviço. O transporte antigo do MCP (HTTP+SSE, antes de março de 2025) e servidores que rodam como programa
num computador não funcionam. Um serviço em casa só funciona se o serviço do Pockon o alcança, no endereço exato digitado. O login
precisa que o endereço público do painel (`PUBLIC_URL`) seja https, menos em `localhost`.

**Testado de verdade, sem conta:** DeepWiki e Microsoft Learn conectaram e listaram as ações; Notion e Linear levaram à página de login deles.
O DeepWiki não diz que as ações dele só leem, então elas começam pedindo. **Não testado:** um login até o fim, e uma ação de verdade.

## Saber se ele aprende

- **O placar:** quantas respostas precisaram de correção, com e sem memórias, semana a semana. Ele lê o que já foi registrado e não pergunta
  a nenhum modelo, então não custa nada. A comparação só aparece com 10 respostas de cada tipo.
- **Os casos**, para quem muda o cérebro: 84, em português e inglês, contra modelos de verdade com a sua própria chave.

  ```sh
  cd service/server
  EVAL_MODEL=anthropic:claude-haiku-5-5 EVAL_MODEL_KEY=... bun run eval:brain
  ```

  Acrescente `EVAL_DECIDE=typesafe:jev-1.16.0` e `EVAL_DECIDE_KEY` para o modelo de decisão. **Ainda não rodaram com uma chave de verdade.**

## O que foi decidido, e por quê

Perguntas feitas ao dono do projeto em 23/12/2026, uma de cada vez, depois de estudar o agentes.chat. Horário de Brasília.

| Hora | A pergunta | As opções | A escolha | O motivo |
|---|---|---|---|---|
| 11:09 | O que ele decide sozinho? | Só o interno · o interno e o que dá para desfazer · quase tudo | A segunda (#82) | Pedir licença para tudo cansa; agir sem licença no que não tem volta é perigoso. É também o padrão do agentes.chat |
| 11:09 | E quando demora? | Esperar na tela · avisar e trabalhar por trás · perguntar antes | A segunda (#83) | Uma pesquisa leva minutos, e o gadget não pode ficar preso nela |
| 11:11 | Ele pode falar primeiro? | Nunca · com motivo e limite · bem ativo | A segunda, "com ressalvas de ele ser proativo sempre" (#84) | O gadget faz som perto da pessoa: o limite é do som, nunca da iniciativa |
| 11:12 | E sem conta de decisão? | Obrigatória · opcional com reserva · desligar essas partes | A segunda, igual ao agentes.chat instalado em casa (#85) | Quem instala pode ter só uma chave. No teste publicado por eles, com 46 casos, o modelo comum fez 8 mudanças prejudiciais na memória e o de decisão nenhuma: por isso ele não julga a memória |
| 11:14 | Como medir se aprende? | Só um comando · o comando e um placar · também um botão para testar modelos | A segunda, e que a repetição vire aprendizado ou habilidade (#86, #87) | O placar não custa nada, porque lê o que já foi registrado |
| 11:16 | O que ele alcança fora? | Nada · a internet para ler · tudo | A segunda (#88) | Sem internet não responde "vai chover amanhã?"; mexer nas contas da pessoa pede mais cuidado |

Junto com a última resposta veio um pedido: **tudo isso se configura no painel**, com as chaves e os campos necessários.

## De onde vêm as ideias

O comportamento foi estudado no agentes.chat, que faz isso há mais tempo: memórias com a origem, a nova no lugar da antiga, e
nenhum resultado afirmado sem que uma ferramenta o tenha dado. O código deles é AGPL-3.0 e o do Pockon é Apache-2.0, então
**nenhum código é copiado**: só as ideias, escritas de novo para uma pessoa e um agente.
