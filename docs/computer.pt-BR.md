# O computador do agente

[English](computer.md) · **Português**

Um computador pequeno, só do agente, onde ele guarda arquivos e roda comandos: baixa uma planilha, lê, calcula, escreve o relatório e
deixa pronto. É um contêiner separado do serviço, e funciona igual com qualquer IA: Claude Code, Codex, OpenCode ou uma chave de API.
Desenhado primeiro e aprovado pelo dono em 28/12/2026 (decisão 140).

## O que a pessoa tem

- **Arquivos**, no painel: o que o agente criou, baixou ou recebeu, em pastas. Dá para enviar, baixar, pedir uma mudança, voltar a uma
  versão de antes e tirar da lixeira.
- **O que ele pode fazer**, em **Cérebro › Ajustes**: para ler, mudar arquivos, rodar, instalar e usar a internet, uma destas: perguntar
  sempre, perguntar uma vez por tarefa, fazer sem perguntar, nunca.
- **O que ele rodou**, no mesmo lugar: os últimos comandos, e se a pessoa aprovou, negou, ou se o Pockon bloqueou.
- **No gadget**, um cartão com o comando exato antes de rodar e, embaixo, o que as regras acharam; um toque no comando mostra tudo. O que apaga tem um botão vermelho, e o que foi bloqueado diz isso. Se ninguém responde, não é feito. (A partir do firmware 0.3.22; um mais antigo mostra as mesmas palavras no cartão de sempre.)

Um servidor sem esse contêiner não tem Arquivos, e o agente não tem nenhuma dessas ferramentas.

## Quatro proteções, uma atrás da outra

| | O que faz | No que não confia |
|---|---|---|
| **1. Um computador separado** | Sem nenhum segredo do serviço, sem internet, sem administrador. Cada conta é um usuário próprio nele e não vê as outras | No comando |
| **2. Regras fixas** | O nosso código lê o comando antes de rodar: comum, perigoso ou bloqueado | No que a IA diz que o comando faz |
| **3. Uma segunda opinião** | O modelo de decisão, quando há um, também lê. Ele só pode deixar mais rígido | Em as regras terem pensado em tudo |
| **4. Ataques a cada mudança** | Mais de cem comandos, e o contêiner atacado por dentro, antes de publicar qualquer coisa | Em nós mesmos |

## As regras

Ficam em `service/server/src/brain/guard.ts`. Elas cortam o comando como o terminal faz, e olham dentro de `bash -c`, `$( )`, `|`,
`xargs`, `find -exec` e dos programas da pasta que ele roda, com o que eles importam.

- **Perigoso: sempre pergunta**, qualquer que seja o ajuste, e uma rotina nunca faz sozinha. Apagar (com quantos arquivos vão), escrever
  por cima, mandar dados para fora, programas que escondem o que fazem, e tudo o que as regras não conseguem ler.
- **Bloqueado: não existe botão para permitir.** Sair da pasta, virar administrador, rodar algo da internet que ninguém viu, comandos
  escondidos, travar o computador, desligar proteções. A pessoa fica sabendo uma vez em cada trabalho, e ali pode parar tudo.
- Um arquivo que a pessoa enviou não é mudado sem perguntar.
- O que uma página ou um arquivo diz nunca é uma ordem. Um endereço que surgiu depois de ler algo de fora é sempre perguntado.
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

- No gadget, as telas aprovadas que acompanham um trabalho passo a passo, mostram um arquivo pronto e contam o que falhou: ele usa os cartões que já tem.
- Abrir um arquivo no celular a partir do gadget, com um QR code.
- Medir com IAs de verdade quantas vezes cada uma tenta o que não deve.
