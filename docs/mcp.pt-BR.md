# MCP: agentes que chegam ao gadget

[English](mcp.md) · **Português**

Um agente que fala MCP (Claude Code, Claude, Gemini CLI, Codex e outros) manda avisos ao Pockon de uma pessoa e pede a
aprovação dela, com as mesmas regras e mensagens da [API](api.pt-BR.md).

## Conectar

O agente abre o navegador, a pessoa entra no painel e toca em **Permitir**. Não há chave para copiar. Os comandos de
cada agente estão no painel, em **MCP**:

```sh
claude mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp
claude mcp login pockon

codex mcp add pockon --url https://pockon.cubo.company/mcp
```

No claude.ai e no aplicativo do Claude: **Configurações › Conectores › Adicionar conector personalizado**, com o
endereço `https://pockon.cubo.company/mcp`. Qualquer outro cliente: um servidor do tipo HTTP em `<seu serviço>/mcp`.

A tela **Permitir** mostra o nome do agente, o que ele poderá fazer (dá para desmarcar as aprovações) e para onde vai a
resposta. Nela a pessoa escolhe **quais gadgets o agente alcança**: um, alguns ou **Todos**, que inclui também os
adicionados depois. O painel lista os agentes conectados, com os gadgets e o último uso de cada um, troca os gadgets de
qualquer um já a partir da próxima mensagem, e desconecta.

### Com uma chave

Para o que não tem navegador, uma chave de **API › Nova chave** vai no cabeçalho `Authorization: Bearer pk_…`.
É também o único jeito num Pockon servido por `http` simples em casa: o login pelo navegador exige `https`, ou o mesmo
computador.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `pockon_gadgets` | os gadgets que o agente alcança, se cada um está online e em que idioma escrever |
| `pockon_notify` | um aviso: `title`, `text`, `urgent`, `gadget` |
| `pockon_ask` | uma aprovação com um ou dois botões; espera o toque |
| `pockon_question` | uma pergunta com até 8 respostas em lista, para tocar em uma, marcar várias ou responder falando |
| `pockon_ask_result` | continua esperando uma aprovação ou uma pergunta que voltou como `pending` |
| `pockon_cancel` | tira uma aprovação ou uma pergunta do gadget |

O `pockon_ask` e o `pockon_question` esperam até 45 segundos e então respondem `pending` com o id, porque muitos clientes desistem de uma
chamada depois de 60. Toda resposta que não é um toque (`pending`, `timeout`, `cancelled`) diz "não aprovado".

## Perguntas no gadget

Um agente pergunta, e a pessoa responde com um toque, com várias marcas, ou segurando a tela e falando; o que foi ouvido
aparece antes de ir ([Avisos](notices.pt-BR.md#uma-pergunta-com-as-respostas)). Uma resposta não é uma aprovação, e a
ferramenta diz isso. Precisa do firmware 0.3.26; com um mais antigo, a ferramenta manda atualizar.

O **Claude Code** tem perguntas próprias, que chegam ao gadget sozinhas com os hooks abaixo. O **Codex**, o
**Antigravity** e o **OpenCode** usam o `pockon_question`: o painel, em **MCP**, tem a conexão de cada um e o texto para
juntar ao arquivo de instruções dele, para ele perguntar aqui e não no computador. Qualquer outro agente com MCP
funciona do mesmo jeito.

## Permissões e perguntas do Claude Code no gadget

Com isto no `~/.claude/settings.json`, o que o Claude Code perguntaria no terminal aparece também no gadget: uma permissão
com **Negar** e **Permitir**, e as perguntas dele com as respostas em lista:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "http",
            "url": "https://pockon.cubo.company/api/v1/hooks/claude-code",
            "timeout": 600,
            "headers": { "Authorization": "Bearer $POCKON_KEY" },
            "allowedEnvVars": ["POCKON_KEY"]
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          {
            "type": "http",
            "url": "https://pockon.cubo.company/api/v1/hooks/claude-code",
            "timeout": 5,
            "headers": { "Authorization": "Bearer $POCKON_KEY" },
            "allowedEnvVars": ["POCKON_KEY"]
          }
        ]
      }
    ]
  }
}
```

- No computador continua aberto também, e vale a primeira resposta. É o `PostToolUse` que tira do gadget o que foi decidido
  no computador: sem ele, fica lá até o tempo acabar.
- Várias perguntas vêm uma depois da outra ("2 de 3"). Uma delas sem resposta por 4 minutos: todas ficam com o
  computador.
- Sem toque em uma permissão por 2 minutos, sem gadget ou com o serviço fora do ar: nada é decidido, e o Claude Code pergunta no
  computador.
- O gadget mostra exatamente o que vai rodar. O que não cabe inteiro (mais de 280 caracteres), ou tem caracteres que as
  fontes dele não têm, só manda um aviso para decidir no computador: ninguém permite o que não pôde ler.
- As regras do próprio Claude Code continuam valendo: o que uma regra dele proíbe, o gadget não libera.

Testado com o Claude Code 2.1.354: um comando permitido no gadget rodou, e um negado não. Com o 2.1.358, uma pergunta foi
respondida pelo hook, com uma opção e com palavras livres, e chegou ao agente.

## Segurança

- **Ninguém entra sem o "Permitir" do dono.** Um agente pode se apresentar, e isso não lhe dá nada. O que ninguém
  permitiu em um dia é apagado.
- **Desconectar vale na hora:** a permissão é lida a cada pedido, não só quando um token vence.
- **Só os gadgets escolhidos.** Os outros não existem para o agente: ele não lista nem manda nada para eles. Vale também
  para uma chave, cujos gadgets são escolhidos ao criá-la. Um gadget tirado da conta sai dessas listas; adicionado de
  novo, é escolhido de novo.
- **O login só serve para o servidor MCP:** os tokens dele não abrem o painel nem a API, e se renovam sozinhos.
- **Uma chave por agente**, para os que usam chave: mostrada uma vez, só o hash dela é guardado. Apagar a chave para o agente na hora.
- **Uma chave só faz aquilo para que foi criada:** um sistema que só informa recebe uma chave sem aprovações, e as
  ferramentas de aprovação nem aparecem para ele.
- **Limites:** 20 mensagens por minuto e 5 aprovações esperando, por chave. Um agente em laço não enche o gadget.
- **Só o gadget responde.** Nenhuma ferramenta ou rota aprova pela pessoa; um agente não aprova a si mesmo.
- Pedidos de páginas de outros sites (outro `Origin`) são recusados.
- O gadget mostra quem pede: o nome da chave, ou o nome que o agente deu ao ser permitido. Esse é a palavra dele, por isso a
  tela **Permitir** também mostra para onde vai a resposta, que ele não consegue falsificar.

Testado com o Claude Code 2.1.354 e o Codex. O protocolo é do plugin de MCP do [Better Auth](https://www.better-auth.com);
o que é do Pockon está em `service/server/src/oauth.ts`.
