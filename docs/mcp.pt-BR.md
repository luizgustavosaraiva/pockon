# MCP: agentes que chegam ao gadget

[English](mcp.md) · **Português**

Um agente que fala MCP (Claude Code, Gemini CLI, Codex e outros) manda avisos ao Pockon de uma pessoa e pede a
aprovação dela, com as mesmas chaves, regras e mensagens da [API](api.pt-BR.md).

## Conectar

Crie uma chave no painel, **Integrações › Nova chave da API**, uma por agente. A janela que mostra a chave já traz o
comando pronto para cada um:

```sh
claude mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp \
  --header "Authorization: Bearer $POCKON_KEY"

gemini mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp \
  --header "Authorization: Bearer $POCKON_KEY"
```

Em qualquer outro cliente: um servidor do tipo HTTP em `<seu serviço>/mcp`, com o cabeçalho
`Authorization: Bearer pk_…`.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `pockon_gadgets` | os gadgets da conta, se cada um está online e em que idioma escrever |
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

- **Uma chave por agente**, mostrada uma vez; só o hash dela é guardado. Apagar a chave para o agente na hora.
- **Uma chave só faz aquilo para que foi criada:** um sistema que só informa recebe uma chave sem aprovações, e as
  ferramentas de aprovação nem aparecem para ele.
- **Limites:** 20 mensagens por minuto e 5 aprovações esperando, por chave. Um agente em laço não enche o gadget.
- **Só o gadget responde.** Nenhuma ferramenta ou rota aprova pela pessoa; um agente não aprova a si mesmo.
- Pedidos de páginas de outros sites (outro `Origin`) são recusados.
- O gadget mostra quem pede: o nome da chave, que um agente não consegue mudar pelo MCP.

A seguir: entrar pelo navegador (OAuth) em vez de colar uma chave, que é o que os conectores do claude.ai exigem.
