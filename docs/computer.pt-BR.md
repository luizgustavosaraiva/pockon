# O computador do agente

[English](computer.md) · **Português**

Um computador pequeno, só do agente, onde ele guarda arquivos e roda comandos: baixa uma planilha, lê, calcula, escreve o relatório e
deixa pronto. É um contêiner separado do serviço, e funciona igual com qualquer IA: Claude Code, Codex, OpenCode ou uma chave de API.
Desenhado primeiro e aprovado pelo dono em 28/12/2026 (decisão 140).

## O que a pessoa tem

- **Arquivos**, no painel: o que o agente criou, baixou ou recebeu, em pastas. Dá para enviar, baixar, pedir uma mudança, voltar a uma
  versão de antes e tirar da lixeira.
- **O que ele pode fazer**, em **Cérebro › Ajustes**: para ler, mudar arquivos, rodar, instalar, usar a internet e **o que é perigoso ou
  suspeito**, uma destas: perguntar sempre, perguntar uma vez por tarefa, fazer sem perguntar, nunca. De fábrica, ele faz tudo até o
  fim sozinho e só pergunta no último caso.
- **O que ele rodou**, no mesmo lugar: os últimos comandos, e se a pessoa aprovou, negou, ou se o Pockon bloqueou.
- **No gadget**, quando precisa perguntar, um cartão com o comando exato e, embaixo, o que as regras acharam; um toque no comando mostra tudo. O que apaga tem um botão vermelho, e o que foi bloqueado diz isso. Se ninguém responde, não é feito. (A partir do firmware 0.3.22; um mais antigo mostra as mesmas palavras no cartão de sempre.)

## Um arquivo chega à pessoa

Quando o que foi pedido termina num arquivo, o cartão no gadget é o arquivo: o nome, o tipo e o tamanho.

- **Enviar** lista os serviços que a pessoa conectou e que podem guardar ou mandar um arquivo e, depois deles, **Abrir no painel**. Sem
  nenhum conectado, o cartão vai direto para o painel. O Pockon não manda e-mail por conta própria: um serviço de e-mail é um dos conectados.
- **O toque é o sim** para pôr aquele arquivo naquele serviço, entre as coisas da própria pessoa ou para o e-mail dela. Outro arquivo,
  outro serviço ou o endereço de outra pessoa perguntam num cartão. Um arquivo que sai no meio de um trabalho também pergunta, a não
  ser que a pessoa tenha deixado aquela ferramenta em "Sem pedir".
- **Um e-mail ou um drive alcançado por outro serviço**, como o executor.sh ou o Keyhall: o agente procura lá dentro, e o cartão mostra o
  nome do que ele achou, como Gmail. Esses serviços costumam receber código, que regras fixas não sabem ler. Por isso o toque só basta
  quando o modelo de decisão (Jev) tem certeza de que a chamada põe só aquele arquivo ali e não faz mais nada, e não há outro endereço
  nela. Sem modelo de decisão, ou na dúvida, um cartão mostra a chamada. Quando o serviço para e pede um sim dele, o arquivo não é dado
  como enviado.
- **O conteúdo nunca passa pela IA:** ela escreve `{{base64:caminho}}`, `{{text:caminho}}` ou `{{link:caminho}}` onde o arquivo entra, e
  o serviço coloca lá, até 8 MB por chamada.
- **O endereço**, `/a/` e dez letras e números sorteados, abre a página do arquivo com o login da conta dona dele. Para outra conta, a
  resposta é a mesma de um endereço que não existe.
- O cartão espera um dia e não segura a tela acesa: dá para sair dele, e ele fica nos avisos. É do firmware 0.3.23; um mais antigo
  mostra as duas primeiras opções e o endereço no cartão de sempre, por dez minutos.

Um servidor sem esse contêiner não tem Arquivos, e o agente não tem nenhuma dessas ferramentas.

## Quatro proteções, uma atrás da outra

| | O que faz | No que não confia |
|---|---|---|
| **1. Um computador separado** | Sem nenhum segredo do serviço, sem internet, sem administrador. Cada conta é um usuário próprio nele e não vê as outras | No comando |
| **2. Regras fixas** | O nosso código lê o comando antes de rodar: comum, perigoso ou bloqueado | No que a IA diz que o comando faz |
| **3. Uma segunda opinião** | O modelo de decisão, quando há um, julga o que as regras não conseguem dizer. Ele nunca libera o que é bloqueado | Em as regras terem pensado em tudo |
| **4. Ataques a cada mudança** | Mais de cem comandos, e o contêiner atacado por dentro, antes de publicar qualquer coisa | Em nós mesmos |

## As regras

Ficam em `service/server/src/brain/guard.ts`. Elas cortam o comando como o terminal faz, e olham dentro de `bash -c`, `$( )`, `|`,
`xargs`, `find -exec` e dos programas da pasta que ele roda, com o que eles importam.

- **O trabalho dele anda sozinho.** Criar, ler, mudar, mover e rodar arquivos, instalar, e apagar o que ele criou neste mesmo trabalho. O
  que for escrito por cima volta pela versão de antes.
- **Perigoso ou suspeito: pergunta,** a não ser que a pessoa escolha outra coisa. Apagar o que já existia (com quantos arquivos vão), mandar
  dados para fora, rodar um programa que veio da internet, programas que escondem o que fazem, e tudo o que as regras não conseguem ler.
- **Com um modelo de decisão** (em **IA**, como o Jev), ele julga o que ficou em dúvida: libera o que é claramente parte do pedido e segura
  o que não combina com ele, também num comando que as regras acham comum, depois que algo de fora foi lido. Na dúvida, ou sem resposta em
  3 segundos, valem as regras. Ele não decide sobre apagar pelo nome o que já existia, nem sobre mandar dados para fora.
- **Bloqueado: não existe botão para permitir,** qualquer que seja o ajuste. Sair da pasta, virar administrador, rodar algo da internet que
  ninguém viu, comandos escondidos, travar o computador, desligar proteções. A pessoa fica sabendo uma vez em cada trabalho, e ali pode
  parar tudo.
- O que uma página ou um arquivo diz nunca é uma ordem. Um endereço que surgiu depois de ler algo de fora é tratado como suspeito.
- **Um resultado, uma vez.** Um trabalho termina em um cartão; quando tudo o que havia para fazer foi o que a pessoa acabou de aprovar no
  gadget, em nenhum.
- **Uma rotina** roda sozinha o que foi aprovado, se a pessoa disser que sim depois que deu certo: exatamente aquele comando, com aquele
  programa e aqueles sites. Se uma letra muda, ele pergunta de novo.

Um programa ainda pode esconder o que faz de quem só o lê. Por isso a primeira proteção não depende das regras, e por isso **tudo é
guardado antes de cada comando**: o que for mudado ou apagado volta por 30 dias.

## Por dentro

Uma imagem, `ghcr.io/luizgustavosaraiva/pockon-computer`, em dois contêineres:

- **computer** (`computer.ts`) roda os comandos e guarda os arquivos. Fica só em uma rede sem saída.
- **door** (`door.ts`) é a única entrada e a única saída. Passa os pedidos do serviço, com a `COMPUTER_KEY`, e deixa um comando chegar aos
  sites aprovados com um passe que acaba junto com o comando: só HTTPS, nunca um endereço privado.

Ele tem bash, Python 3 (pandas, openpyxl, matplotlib, docx, pypdf, reportlab…), Node, git, curl, jq e poppler. `pip install` e `npm
install` funcionam depois de um sim, e ficam na pasta da pessoa.

| Limite | Quanto |
|---|---|
| Arquivos de uma conta | 1 GB (`ACCOUNT_MB`), e o dobro disso de versões antigas e lixeira |
| Um arquivo | 100 MB |
| Um comando | 2 minutos, até 10 quando pede; cerca de 700 MB de memória por programa (`RUN_MB`; o que o Node reserva para o código e não usa não conta); 200 processos |
| O contêiner | 1 GB de memória, 1 processador, em `selfhost/compose.yml` |

Parados, os dois usam cerca de 70 MB de memória.

## Colocar para rodar

O `install.sh` já faz isso. À mão, copie as partes `computer` e `door` do [compose.yml](../service/selfhost/compose.yml), **com as redes e
os limites delas**, e dê ao serviço a mesma `COMPUTER_KEY` (24 letras ou mais), em uma variável ou no arquivo
`/run/secrets/computer_key`. Ele procura a porta em `http://pockon-door:4000`; `COMPUTER_URL` diz outro endereço.

## Testar

```sh
cd service && docker build -t ghcr.io/luizgustavosaraiva/pockon-computer:latest computer
export COMPUTER_KEY=only-for-this-test-000000 COMPUTER_TEST=http://127.0.0.1:4400
PUBLIC_URL=x DB_PASSWORD=x BETTER_AUTH_SECRET=x SETUP_CODE=x \
  docker compose -p pockon-test -f selfhost/compose.yml -f computer/test.yml up -d --wait computer door
bun test computer/computer.test.ts                      # ataca por dentro
cd server && bun test test/computer.test.ts             # os cartões, o sim e o não, com um substituto da IA
bun test test/guard.test.ts                             # só as regras, contra evals/commands.ts
```

Os três rodam a cada PR. Achou um comando que passa pelas regras? Coloque-o primeiro em `evals/commands.ts`.

## O que ainda falta

- No gadget, as telas aprovadas que acompanham um trabalho passo a passo: ele usa as que já tem.
- Mandar um arquivo para um serviço de verdade, como Google Drive ou Gmail: só foi usado um serviço feito para o teste.
- Medir com IAs de verdade quantas vezes cada uma tenta o que não deve.
