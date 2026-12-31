# Os planos de IA que você já paga

[English](ai-plans.md) · **Português**

O Assistente pode pensar com um plano do **Claude** ou do **ChatGPT**, no lugar de uma chave paga pelo uso. No painel, em **IA**,
aperte **Adicionar conta de modelo** e escolha o plano. A chave de API continua funcionando, e dá para ter os dois.

| Plano | Como você entra | Quem pensa |
|---|---|---|
| Claude (Pro, Max, Team) | Abra a página da Anthropic, entre e cole no painel o código que ela mostra | Claude Code |
| ChatGPT (Plus, Pro, Business) | Copie o código do painel, abra a página da OpenAI e digite-o lá | Codex |

- **A voz é à parte.** Os planos não ouvem nem falam. O seu próprio servidor transcreve o que você diz, sem chave; para ouvir as respostas,
  adicione uma voz ([Voz](voice.pt-BR.md#ligar)).
- **O plano que entra passa a responder.** Quem respondia antes fica em **Se o plano chegar ao limite**. Sem ninguém ali, o gadget diz
  até quando esperar.
- **O uso conta no seu plano**, com os limites dele e as regras de quem o vende.
- **Se o ChatGPT não aceitar o código**, ligue a entrada por código em ChatGPT › Configurações › Segurança.

## Como funciona

O contêiner traz os dois programas como os fabricantes os publicam, em versões fixas conferidas por checksum. O Pockon não chama a IA
com a sua entrada: ele abre o programa do fabricante, entrega a pergunta e lê a resposta.

```mermaid
flowchart LR
  G[Gadget] --> S[O seu serviço do Pockon]
  S -->|pergunta| P[Claude Code ou Codex]
  P -->|a sua entrada| M[Anthropic ou OpenAI]
  P -->|pede uma ferramenta| S
  P -->|resposta| S --> G
```

- **O Claude Code** roda uma vez por resposta (`claude -p`, em JSON), sem nenhuma ferramenta própria. Ele alcança as do cérebro por MCP,
  no endereço interno do contêiner, com uma senha que deixa de valer quando a resposta acaba.
- **O Codex** roda como `codex app-server`, um por conta, e sai depois de 10 minutos sem uso. Cada resposta é uma conversa que não fica
  guardada. Comandos, arquivos, web e outros agentes ficam desligados, e toda permissão que ele pede é recusada.
- **O cérebro é o mesmo:** memória, rotinas, cartões que pedem o seu sim e a busca são do Pockon, não do programa.

## Onde fica a entrada

Cada conta é uma pasta em `PLANS_DIR` (`/data/plans` no contêiner), que só o usuário do serviço abre. Quem escreve e lê ali é o programa
do fabricante; o Pockon nunca abre o que está dentro, e os programas não recebem nenhum segredo do servidor. Apagar a conta no painel sai
dela e apaga a pasta.

**`/data` precisa ser um volume.** Sem ele, cada atualização do contêiner pede para entrar de novo. O `install.sh` já cria um.

## Quanto custa ao servidor

| | Claude Code | Codex |
|---|---|---|
| Memória enquanto responde | cerca de 103 MB | cerca de 290 MB |
| Uma pergunta curta com duas ferramentas | 1,7 a 2,8 s (Sonnet), 0,9 a 2,1 s (Haiku) | 1,9 a 4,6 s (GPT-6 Luna) |

Medido num computador em 28/12/2026, poucas vezes cada, com contas de verdade. Até quatro respostas vão ao mesmo tempo; as outras
esperam. A imagem tem cerca de 1,4 GB.

## Atualizar os programas

As versões e os checksums estão em `service/Dockerfile`. Depois de mudá-los, rode os testes e uma pergunta de verdade com cada plano: os
testes usam programas que fazem o papel dos verdadeiros.
