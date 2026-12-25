[English](charm-parity.md) · **Português**

# O que o Agentes Charm fazia, e onde fica no Pockon

O dono pediu, em 24/12/2026: tudo o que o Agentes Charm já tinha, desacoplado do código do agentes.chat e transformado em
módulo, com o mínimo de mudança do lado deles. Esta é a lista, conferida contra os cinco pull requests do Charm
(#2366, #2367, #2368, #2439 e #2929) e contra o nosso código. O plugin só está completo quando nenhuma linha disser "falta".

**Onde** diz quem faz: **Pockon** (vale para qualquer plataforma), **plugin** (o pacote `agentes-chat`) ou **módulo** (a parte
pequena dentro do agentes.chat).

| O Charm | Onde | Estado |
|---|---|---|
| Parear com um código, a lista de aparelhos, renomear, remover | Pockon | feito |
| Procurar e oferecer firmware novo, a pessoa manda instalar | Pockon | feito |
| Encontrar o aparelho | Pockon | feito |
| Transformar fala em texto e texto em fala, com o provedor à escolha | Pockon | feito |
| Conectar uma conta e permitir | Pockon e módulo | feito, com um agentes.chat de verdade no computador |
| Falar com qualquer agente com quem a pessoa pode falar | plugin e módulo | feito, idem |
| Rosto, cor, olhos, acessório e expressões de cada agente | plugin | feito |
| A resposta só fala no gadget se a conversa veio dele | módulo | feito |
| O que o agente está fazendo, e uma execução que para | plugin e módulo | feito |
| Aprovar ou recusar, vendo tudo o que vai rodar | plugin e módulo | feito, idem |
| Um agente proposto, com o rosto dele | plugin e módulo | feito, idem |
| 👍 e 👎 numa resposta | | tirado pelo dono (decisão 109) |
| Os sons do agentes.chat | plugin, tocados pelo Pockon | feito |
| Soltar a tela quando a conversa passa para o app | plugin e módulo | feito |
| Uma voz para cada agente | Pockon, plugin e módulo | feito, com substitutos das vozes; ainda não numa placa |
| Perguntas e cartões de escolha, com uma ou várias perguntas, por toque ou por voz | plugin e módulo | feito, idem |
| Votos, equipes, configurações, missões e eventos | plugin e módulo | feito, idem; ainda não numa placa. O que não cabe inteiro, um evento que se repete, apagar um agente e um trabalho caro que ele oferece continuam no app |
| "Me chame pelo gadget" | módulo | feito, com um modelo substituto no simulador; ainda não numa placa. O que o agente pede em canais também vai, nunca o que é dito lá |
| A última conversa com cada agente | plugin e módulo | feito, idem; ainda não numa placa |
| Preparar o agente enquanto a pessoa ainda fala | plugin e módulo | falta |
| Lembretes que tocam no gadget | Pockon | parcial: o cérebro do Pockon tem os dele; um agente ainda não cria um |
| Ligação sem segurar, que o agente encerra | Pockon, plugin e módulo | falta |
| Gravação com ata | Pockon | pronta, no core ([Gravador](recorder.pt-BR.md)); ainda não numa placa de verdade |
| Uma lista, escolha ou cartão que o agente põe na tela | plugin e módulo | falta |
| Avisos de uma rotina | plugin e módulo | falta |
| Foco, lugares e o resumo da manhã | Pockon | falta |
| Um app do gadget que entrega o que mediu a um agente (cronômetro, calorias) | Pockon e plugin | falta |
| Ver a tela do gadget de longe | Pockon | falta |

## Regras que valem para as linhas que faltam

- O que não é do agentes.chat nunca entra no agentes.chat: ele não sabe de firmware, tela, som nem pareamento.
- O módulo cresce em pedaços pequenos: cada linha é um tipo a mais em `/api/pockon` ou nos eventos, e pode virar um pull request só dela.
- O gadget nunca aprova o que não mostrou inteiro.
- Uma tela nova é desenhada no design system e aprovada pelo dono antes de ser construída.
