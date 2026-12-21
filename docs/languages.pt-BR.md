# Idiomas

[English](languages.md) · **Português**

O Pockon começa com dois idiomas: inglês (`en`) e português do Brasil (`pt-BR`). O core decide qual o gadget mostra,
e todos os outros seguem: as telas do próprio core, todos os plugins e todos os clients. Código, comentários e
registros são sempre em inglês, seja qual for o idioma que o gadget mostra.

## Quem decide

- A pessoa escolhe o idioma no gadget (ajustes) ou no painel do serviço. No primeiro boot, o core usa o idioma
  escolhido no site de instalação.
- O core guarda a escolha e avisa todo mundo:
  - o código de plugin lê com `language()` e recebe `PK_EV_LANGUAGE` quando muda;
  - o serviço recebe no `hello` (`"language": "pt-BR"`) e numa mensagem `prefs` quando muda;
  - o serviço passa para a metade do client, que pede à plataforma respostas naquele idioma quando a plataforma
    permite.

## Arquivos de tradução

O core e cada plugin guardam seus textos num arquivo JSON por idioma, com as mesmas chaves em todos:

```
translations/en.json
{
  "approval.title": "Approve?",
  "approval.yes": "Approve",
  "approval.no": "Reject",
  "agent.thinking": "{agent} is thinking",
  "error.offline": "No connection to {service}. Check the Wi-Fi in Settings."
}

translations/pt-BR.json
{
  "approval.title": "Aprovar?",
  "approval.yes": "Aprovar",
  "approval.no": "Recusar",
  "agent.thinking": "{agent} está pensando",
  "error.offline": "Sem conexão com {service}. Confira o Wi-Fi nos Ajustes."
}
```

- As chaves são minúsculas, com um ponto entre a área e o item.
- Os campos variáveis são `{nome}`, preenchidos pelo código. Os mesmos campos têm de aparecer em todos os idiomas.
- As chaves de um plugin são só dele: o core guarda os textos de cada plugin separados, então dois plugins podem usar
  a mesma chave.
- Ao empacotar, a ferramenta compila cada arquivo numa tabela compacta, para o gadget achar as chaves sem ler JSON.

## Regras para quem faz plugin

1. **Trazer todos os idiomas que o core suporta.** A ferramenta de empacotar recusa um plugin sem algum idioma, sem
   alguma chave num deles, ou com campos variáveis diferentes entre os idiomas. O core confere de novo ao instalar.
2. **Nenhum texto visível escrito no código.** Toda frase que a pessoa lê vem de `text(chave)`. Nomes (o nome de um
   agente, de uma plataforma) são dados, não traduções.
3. **Seguir o gadget, não o celular.** O idioma é o que o core informa, mesmo que a conta na plataforma esteja em
   outro.
4. **Caber nos dois idiomas.** O texto em português costuma ser 20 a 30% mais longo que o inglês. As telas são
   conferidas com o mais longo.

## Regras para os clients

- O que a metade do client manda ao gadget para a pessoa ler (avisos, títulos de aprovação, motivos de falha) tem de
  estar no idioma do gadget.
- Quando a plataforma não consegue responder naquele idioma, o client manda o que tem e o gadget mostra como veio.
  Nunca mostra uma chave de tradução nem uma tela vazia.

## O que o core faz quando falta algo

- Chave faltando no idioma ativo: o core mostra o texto em inglês e registra a chave faltante com o id do plugin.
- Chave faltando também em inglês: o core mostra uma mensagem genérica de "texto faltando" no idioma ativo, nunca a
  chave crua, e registra.

## Acrescentar um idioma

Um idioma novo entra primeiro no core (o arquivo de tradução dele e fontes com os caracteres necessários). A partir
da versão seguinte do core, a ferramenta de empacotar passa a exigir o idioma dos plugins novos. Os plugins feitos
antes continuam funcionando e usam o inglês naquele idioma, com um alerta no painel do serviço.
