# O cérebro

[English](brain.md) · **Português**

O agente do próprio Pockon: quem responde no Assistente. Decisão 81. **Planejado: nada daqui está feito ainda**, além da
conversa em si ([Voz](voice.pt-BR.md)).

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
| Conversa que dura | Guardada no banco, dividida entre os gadgets, e ainda lá depois de reiniciar. As partes antigas viram um resumo | 1 |
| Memória | Fatos, preferências e regras que ele guarda quando a pessoa pede, ou quando ela diz algo que dura. A nova toma o lugar da antiga, que fica no histórico | 1 |
| Memória no painel | Uma página para ler, corrigir, apagar e desligar | 1 |
| Cartões | Ele manda um aviso, ou pede um sim ou não, nos cartões que já existem ([API](api.pt-BR.md)) | 2 |
| Lembretes | "Me lembra às cinco": chega como aviso, repete se a pessoa pedir, e dá para listar e cancelar por voz | 2 |
| O gadget | Timer, volume, brilho, abrir um app: o que a pessoa faria com a mão | 3 |
| Trabalho demorado | "Estou procurando" na tela enquanto trabalha; a resposta chega como cartão se a pessoa saiu | 3 |
| Ferramentas de fora | O dono conecta servidores MCP, e tudo o que muda algo fora pede um sim num cartão | 4 |

## Como a memória funciona

- **De onde veio.** Cada memória guarda as palavras da própria pessoa e o dia. O que veio de fora, como uma página ou uma
  ferramenta, nunca é guardado como regra da pessoa.
- **O que entra numa resposta.** Sempre as regras e as preferências; do resto, só o que tem a ver com o que foi dito. A
  pessoa está esperando para ouvir, então o texto tem um limite fixo.
- **Como acha.** A busca por palavras do próprio Postgres, nas duas línguas. A busca por significado precisa de outro tipo de
  chave, então fica para depois, e só se fizer falta.
- **Contradições.** "Agora eu moro em Recife" toma o lugar de "mora em Natal"; os dois dias ficam no histórico.
- **Honestidade.** Ele só diz que guardou, lembrou ou mandou algo quando a ferramenta respondeu que sim.
- **Apagar é apagar.** O que a pessoa tira sai do banco, do histórico e do resumo.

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
