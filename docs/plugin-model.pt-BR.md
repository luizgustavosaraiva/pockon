# O modelo de plugins

[English](plugin-model.md) · **Português**

Para que serve um plugin, o que é dele e o que nunca entra no Pockon por causa de um. Esta página é o alvo: quando outra
página ou o código for diferente, vale esta, e a diferença fica anotada em [Onde estamos](status.pt-BR.md).

## Em uma frase

O Pockon é um pequeno sistema operacional para gadgets, e um plugin (`.pockon`) é um aplicativo para ele: traz as próprias
telas, visual, login e mensagens, pede as permissões de que precisa e roda sem mudar uma linha do firmware.

## As regras

1. **Um firmware só.** Nada no firmware existe por causa de uma plataforma. É a plataforma que adapta o plugin dela ao
   gadget, não o gadget que se adapta à plataforma.
2. **O mesmo vale para o serviço e o painel.** Eles instalam plugins, passam as mensagens deles adiante e emprestam o que é
   geral (voz, avisos, armazenamento). Não têm tela, tabela nem código de uma plataforma.
3. **O pacote tem tudo da plataforma:** código, telas, animações, sons, textos, o login de que precisa e como as mensagens
   dela são traduzidas.
4. **Qualquer pessoa pode fazer um**, sem pedir para nós e sem mexer neste repositório. O pacote pode morar em qualquer
   lugar.
5. **Permissões, como no Android.** O manifesto lista, e a pessoa aceita ao instalar.
6. **O que vários plugins precisam pode entrar no core**, como uma função geral que qualquer um usa. Nunca uma que sirva a
   uma plataforma só.
7. **Um plugin não pode quebrar o gadget.** O modo seguro, as atualizações e os Ajustes ficam sempre ao alcance.
8. **O esquema pode mudar** quando um plugin de verdade mostrar que falta algo. O acoplamento não pode.

## Três exemplos

| Plugin | O que traz | O que pede | O que muda no firmware |
|---|---|---|---|
| Nível | um app que desenha a bolha | sensor de movimento | nada: o core oferece o sensor a qualquer plugin |
| Últimos cron jobs | um app com a lista, e como ler cada requisição | mensagens do serviço | nada |
| agentes.chat | bots com corpo e animação, conversa, cartões, menus | mensagens, voz, avisos, usar como Início | nada |

Um plugin do Muse, do OpenBot ou do tucano.sh é feito do mesmo jeito que o do agentes.chat.

## No gadget

- Um plugin instalado tem **o ícone dele** entre os apps. Abrir entra na interface dele, que toma o gadget inteiro: telas,
  menus, rosto, sons.
- Com a permissão para isso, **Ajustes › Usar como Início** faz o gadget já ligar naquele plugin.
- Os gestos do core continuam valendo lá dentro, então a pessoa sempre tem como sair.

## Permissões

Declaradas no manifesto, mostradas antes de instalar ("quer usar o sensor de movimento", "quer receber mensagens") e
listadas depois em Ajustes › Plugins. Sem uma permissão, o plugin não recebe aquela função do core nem aquele dado do
serviço. Uma versão nova que pede mais pergunta de novo à pessoa.

Cada permissão é uma área e uma ação, como `motion:read` ou `home:replace`. As que já funcionam e as planejadas estão em
[Pacote do plugin](plugin-package.pt-BR.md#permissões).

**O limite disso:** um plugin é código nativo, e o chip não tem uma parede entre ele e o firmware como um celular tem. As
permissões seguram plugins honestos e enganos; um malicioso poderia contorná-las. Por isso os pacotes são assinados
depois de uma revisão, e um sem assinatura só roda depois que a pessoa sabe que ninguém o revisou, e aceita.

## Mensagens: quem traduz

```
plataforma ── eventos ───▶ serviço do Pockon ──▶ gadget ──▶ o plugin desenha
           ◀─ respostas ──                   ◀──        ◀── a pessoa toca
```

1. A plataforma manda os eventos para um endereço que o serviço dá àquela instalação do plugin.
2. O serviço sabe qual plugin cada gadget tem. Confere quem mandou e as permissões, e passa adiante. Ele não sabe o que o
   evento quer dizer.
3. O evento chega ao plugin no formato que o plugin declarou. Há dois jeitos:
   - **direto:** a plataforma já manda nesse formato, e nada é traduzido;
   - **com um tradutor:** o pacote traz um programa pequeno que transforma um no outro. O serviço o roda isolado: ele só alcança
     o servidor que a pessoa conectou, e nunca vê o login. Veja [Tradutores](translators.pt-BR.md).
4. O plugin no gadget sabe o que significa e desenha.

O que a plataforma implementa, passo a passo: [Conectar uma plataforma](connecting-a-platform.pt-BR.md).

Uma plataforma que não manda eventos para fora precisa de uma mudança do lado dela. No agentes.chat é um pull request
pequeno (abaixo).

## Instalar

- **Pelo painel:** escolher um arquivo, ou um da biblioteca (pacotes já conhecidos, um clique). As permissões aparecem, a
  pessoa aceita, e o gadget baixa pelo Wi-Fi.
- **Pela plataforma:** um botão dela de "conectar um gadget" pode levar a essa mesma tela.
- **Por USB**, como hoje.

## Memória

Todo plugin custa alguma coisa, e a pessoa pode ver. **Ajustes › Memória** mostra a memória em uso e a livre, o
armazenamento, e quanto cada plugin ocupa. O que não cabe é recusado, dizendo quanto falta.

| Memória | Quem usa |
|---|---|
| RAM interna, a mais escassa | só o core |
| RAM externa (PSRAM, 8 MB) | os plugins que estão rodando |
| Flash, 6,9 MB para plugins | os instalados |

Para caber muitos instalados, o código de um plugin entra na memória quando ele abre e sai quando fecha; só fica o que tem
`background:run` ou foi escolhido como Início. Não há um número fixo de plugins: o limite é a memória livre, conferida ao
instalar. O de exemplo carrega em menos de 5 ms.

## agentes.chat, o primeiro

- **O pacote dele** (`agentes-chat.pockon`) tem tudo que é só dele no firmware do Agentes Charm: os bots com corpo,
  animação e expressões, a conversa, os cartões, os menus e os sons. Fica separado do resto, pronto para ir para um
  repositório próprio.
- **Do lado deles, um pull request** no lugar dos cinco do Charm: eventos da conversa (resposta, pensando, trabalhando,
  cartões) enviados para fora, e as decisões de volta, depois que a pessoa aceita numa tela de permissões. O nome não é
  "Dispositivos" (lá são computadores e celulares), nem "Plugins" ou "Extensões" (lá esses nomes já são usados ou estão
  propostos).
- **O que o Charm fazia lá e é geral** (lembretes, gravação com ata, ligação sem segurar) vira função do Pockon para
  qualquer plugin ([decisão 13](decisions.pt-BR.md)).
