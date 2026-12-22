# MCP: agentes que chegam ao gadget

[English](mcp.md) · **Português**

Um agente que fala MCP (Claude Code, Claude, Gemini CLI, Codex e outros) manda avisos ao Pockon de uma pessoa e pede a
aprovação dela, com as mesmas regras e mensagens da [API](api.pt-BR.md).

## Conectar

O agente abre o navegador, a pessoa entra no painel e toca em **Permitir**. Não há chave para copiar. Os comandos de
cada agente estão no painel, em **Integrações › Conectar um agente**:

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

Para o que não tem navegador, uma chave de **Integrações › Nova chave** vai no cabeçalho `Authorization: Bearer pk_…`.
É também o único jeito num Pockon servido por `http` simples em casa: o login pelo navegador exige `https`, ou o mesmo
computador.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `pockon_gadgets` | os gadgets que o agente alcança, se cada um está online e em que idioma escrever |
| `pockon_notify` | um aviso: `title`, `text`, `urgent`, `gadget` |
| `pockon_ask` | uma aprovação com um ou dois botões; espera o toque |
| `pockon_ask_result` | continua esperando uma aprovação que voltou como `pending` |
| `pockon_cancel` | tira uma aprovação do gadget |

O `pockon_ask` espera até 45 segundos e então responde `pending` com o id, porque muitos clientes desistem de uma
chamada depois de 60. Toda resposta que não é um toque (`pending`, `timeout`, `cancelled`) diz "não aprovado".

## Permissões do Claude Code no gadget

Com isto no `~/.claude/settings.json`, o que o Claude Code perguntaria no terminal aparece no gadget, com **Negar** e
**Permitir**:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "http",
            "url": "https://pockon.cubo.company/api/v1/hooks/claude-code",
            "timeout": 130,
            "headers": { "Authorization": "Bearer $POCKON_KEY" },
            "allowedEnvVars": ["POCKON_KEY"]
          }
        ]
      }
    ]
  }
}
```

- Sem toque em 2 minutos, sem gadget ou com o serviço fora do ar: nada é decidido, e o Claude Code pergunta no
  computador.
- O gadget mostra exatamente o que vai rodar. O que não cabe inteiro (mais de 280 caracteres), ou tem caracteres que as
  fontes dele não têm, só manda um aviso para decidir no computador: ninguém permite o que não pôde ler.
- As regras do próprio Claude Code continuam valendo: o que uma regra dele proíbe, o gadget não libera.

Testado com o Claude Code 2.1.354: um comando permitido no gadget rodou, e um negado não.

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
