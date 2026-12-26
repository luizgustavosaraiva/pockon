[English](charm-parity.md) · **Português**

# O que o Agentes Charm fazia, e onde fica no Pockon

O dono pediu, em 24/12/2026: tudo o que o Agentes Charm já tinha, desacoplado do código do agentes.chat e transformado em
módulo, com o mínimo de mudança do lado deles. Os mantenedores recusaram o módulo por enquanto, em 26/12/2026, então vai pelo MCP oficial
deles, sem mudar nada lá (decisão 123). Esta é a lista, conferida contra os cinco pull requests do Charm
(#2366, #2367, #2368, #2439 e #2929) e contra o nosso código. O plugin só está completo quando nenhuma linha disser "falta".

**Onde** diz quem faz: **Pockon** (vale para qualquer plataforma), **plugin** (o pacote `agentes-chat`) ou **MCP** (o que o
agentes.chat já dá a qualquer aplicativo, e que o [tradutor](translators.pt-BR.md) do pacote fala).

| O Charm | Onde | Estado |
|---|---|---|
| Parear com um código, a lista de aparelhos, renomear, remover | Pockon | feito |
| Procurar e oferecer firmware novo, a pessoa manda instalar | Pockon | feito |
| Encontrar o aparelho | Pockon | feito |
| Transformar fala em texto e texto em fala, com o provedor à escolha | Pockon | feito |
| Conectar uma conta e permitir | Pockon e MCP | feito, com um agentes.chat de verdade no computador |
| Falar com qualquer agente com quem a pessoa pode falar | plugin e MCP | feito, idem |
| Rosto, cor, olhos, acessório e expressões de cada agente | plugin | feito |
| A resposta só fala no gadget se a conversa veio dele | plugin | feito |
| O que o agente está fazendo, e uma execução que para | plugin e MCP | feito |
| Aprovar ou recusar, vendo tudo o que vai rodar | plugin e MCP | feito, idem |
| Um agente proposto, com o rosto dele | plugin e MCP | aparece no gadget e é criado no app: o MCP não conta quais instruções o agente receberia |
| 👍 e 👎 numa resposta | | tirado pelo dono (decisão 109) |
| Os sons do agentes.chat | plugin, tocados pelo Pockon | feito |
| Soltar a tela quando a conversa passa para o app | plugin e MCP | feito |
| Uma voz para cada agente | Pockon, plugin e MCP | feito, com substitutos das vozes; ainda não numa placa |
| Perguntas e cartões de escolha, com uma ou várias perguntas, por toque ou por voz | plugin e MCP | feito, idem |
| Votos, equipes, configurações, missões e eventos | plugin e MCP | votos e eventos feitos, ainda não numa placa. Equipes, configurações e missões são decididas no app: o MCP não as mostra. Também o que não cabe inteiro e um evento que se repete |
| "Me chame pelo gadget" | Pockon | pelo MCP do próprio Pockon, conectado ao agentes.chat: o agente avisa ou pergunta. Como no Charm, pedido com palavras, a plataforma não tem como: falta |
| A última conversa com cada agente | plugin e MCP | feito, idem; ainda não numa placa |
| Preparar o agente enquanto a pessoa ainda fala | plugin e MCP | falta |
| Lembretes que tocam no gadget | Pockon | parcial: o cérebro do Pockon tem os dele; um agente ainda não cria um |
| Ligação sem segurar, que o agente encerra | Pockon, plugin e MCP | falta |
| Gravação com ata | Pockon | pronta, no core ([Gravador](recorder.pt-BR.md)); medida na placa quadrada |
| Uma lista, escolha ou cartão que o agente põe na tela | plugin e MCP | falta |
| Avisos de uma rotina | plugin e MCP | falta |
| Foco, lugares e o resumo da manhã | Pockon | falta |
| Um app do gadget que entrega o que mediu a um agente (cronômetro, calorias) | Pockon e plugin | falta |
| Ver a tela do gadget de longe | Pockon | falta |

## Regras que valem para as linhas que faltam

- O que não é do agentes.chat nunca entra no agentes.chat: ele não sabe de firmware, tela, som nem pareamento.
- Uma linha que o MCP deles não alcança fica no app, e o gadget diz isso.
- O gadget nunca aprova o que não mostrou inteiro.
- Uma tela nova é desenhada no design system e aprovada pelo dono antes de ser construída.
