# Avisos

[English](notices.md) · **Português**

Uma fila só para tudo o que chama a pessoa: o serviço, o cérebro, o gravador e cada plugin. É uma função do core (decisão 125),
sem uma palavra sobre nenhuma plataforma.

![As telas](../design/preview/notices-round.png)

## As quatro regras

1. **Nada se perde.** Cada aviso espera na fila até a pessoa cuidar dele, quem mandou retirar, ou o app dele ser aberto.
   O que pede uma decisão fica até ser decidido.
2. **O que precisa de resposta vem primeiro:** uma decisão ou pergunta, depois um aviso urgente, depois a resposta de um agente, depois
   as novidades. Em cada grupo, o mais antigo primeiro.
3. **Os de um mesmo plugin se juntam:** "Tucano: 3 respostas", com os nomes. Decisões nunca se juntam.
4. **Um som só, e nunca cobre o que a pessoa está fazendo.** O que chega junto toca uma vez.

## Onde um aviso aparece

| A pessoa | O que ela vê |
|---|---|
| está usando um app (tocou nos últimos 30 segundos) | uma faixa embaixo por 6 segundos. Um toque abre. Ela ignora um dedo que já estava na tela |
| está no Início, ou não está mexendo | o aviso inteiro, um de cada vez, com quantos vêm depois |
| tocou em **Depois** | um cartão no Início, com quantos esperam e quantos pedem uma decisão |
| abre **Avisos** | todos, na mesma ordem |

Um aviso que sobe sozinho não ouve nada no primeiro meio segundo: um dedo, ou um botão, que ia para outra coisa não responde nada. Deixado
em menos de um segundo e meio, ele não foi lido, e espera no Início.

## De um plugin

Com a permissão `notices:show`. O `notify` diz o que é; o core decide como e quando mostrar:

```c
api->notify(&(pk_notice_t){
    .id = "card-7", .kind = PK_NOTICE_ASK, .who = "Lia",
    .title = "Enviar o relatório?", .text = "Vai para 12 clientes.",
    .option = {"Recusar", "Aprovar"},  // sem elas, o aviso tem "Depois" e "Abrir"
});
```

- `kind`: `PK_NOTICE_NEWS`, `PK_NOTICE_REPLY` ou `PK_NOTICE_ASK`.
- `many`: o título quando várias respostas se juntam, com um `%d`: `"%d respostas"`.
- `notice_over(id)` retira o aviso, por exemplo porque foi respondido em outro lugar.
- `PK_EV_NOTICE` diz o que a pessoa fez: `data` é o id do aviso; `id` é 0 quando ela abriu, 1 ou 2 para a opção.

Só dê opções quando o texto inteiro cabe no aviso: ninguém deve aceitar o que não leu. Os plugins do Tucano e do agentes.chat fazem isso até
70 bytes, e abrem o próprio cartão para o resto. O `notice(título, texto)` continua funcionando, como novidade.

## Limites

- 12 avisos de plugins ao mesmo tempo, além dos 4 do serviço. Com a fila cheia, um novo toma o lugar do que menos importa. A fila fica na memória externa.
- Reiniciar o gadget esvazia a parte dos plugins; a do serviço volta. O plugin ainda tem os cartões dele e diz isso na tela dele.
- Uma decisão que a pessoa viu dentro do plugin, e deixou lá, aparece só no plugin.

## Uma pergunta com as respostas

Qualquer agente pode perguntar com uma lista ([API](api.pt-BR.md)): respostas numeradas, quantas ele der até 8, cada uma com uma linha
que explica, inteiras e nunca cortadas. Um toque responde; onde dá para escolher várias, o toque marca e **Enviar** manda.
Segurar a tela em qualquer lugar, ou o BOOT, ouve a resposta da pessoa, que aparece antes de ir. Sem uma conta de voz,
essa parte não aparece.

A seta de voltar deixa a pergunta na lista enquanto o agente esperar. Com ela na tela, a tela fica acesa. A próxima
pergunta de uma série toma o lugar da anterior, sem som.

## O que foi testado

- No computador: a ordem, a junção, a retirada e a fila cheia (`gadget/tests/test_notices.c`); cada tela nos dois formatos e
  idiomas (`render_ui.c`); os dois plugins; e o simulador, inteiro, nas duas placas.
- Na placa quadrada de verdade, 27/12/2026, com o Tucano e o agentes.chat oficial rodando no computador e voz e modelo de mentira: os dois
  chamaram no mesmo momento com o timer aberto. Uma faixa, depois um aviso atrás do outro, e aprovar no aviso chegou à plataforma.
- Memória interna em repouso, numa versão de teste: 83,6 KB livres na placa quadrada. Na redonda, 117,5 KB depois de ligar (116,5 KB antes da fila).
- Na placa redonda de verdade, no mesmo dia: a pergunta do Tucano e depois uma resposta do agentes.chat enquanto ela esperava, na faixa sobre o timer, no Início e
  na lista. A primeira tentativa perdeu essa resposta: o Início foi apertado bem quando ela subia, e isso contava como lida. Agora ela fica, testado nas duas placas.
- Uma pessoa com dois gadgets: o que é decidido num sai do outro, com o Tucano e o agentes.chat de verdade (`translator.e2e.ts` de cada um).
- **Não testado:** as duas plataformas chamando no mesmo instante na placa redonda de verdade; uma pergunta respondida num de dois gadgets de verdade (uma aprovação foi); a bateria.
