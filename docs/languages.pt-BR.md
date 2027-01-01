# Idiomas

[English](languages.md) · **Português**

O Pockon começa com dois idiomas: inglês (`en`) e português do Brasil (`pt-BR`). O core decide qual o gadget mostra,
e todos os outros seguem: as telas do próprio core, todos os plugins e todos os clients. Código, comentários e
registros são sempre em inglês, seja qual for o idioma que o gadget mostra. O gadget, o serviço e o painel também falam
francês (`fr`), que vem da comunidade.

## Painel

Escolha **Português**, **English** ou **Français** na entrada, no menu da conta ou em **Minha conta**. Antes de entrar, vale `pockon:language` no armazenamento local, depois o idioma do navegador (português para `pt`, francês para `fr`, inglês dos Estados Unidos nos demais casos). Uma escolha explícita na entrada atualiza a conta. Caso contrário, vale a preferência da conta após entrar. A troca mantém a página, os campos preenchidos e o idioma do gadget.

Acrescente as mesmas chaves a `en.json` e `pt-BR.json`, em `service/web/src/translations/`; o que falta em outro idioma aparece em inglês. Tamanhos de arquivo, aspas e perguntas inteiras também são textos (`text.mb`, `text.quoted`, `files.delete_confirm`), porque cada idioma escreve e espaça do seu jeito. Use `tr` para texto, `rich` para elementos no meio da frase e `_one` com `n` numérico para o singular. Rode `bun test` em `service/web` para conferir os catálogos e seus marcadores.

## Pedidos ao serviço

O painel manda `Accept-Language`. O serviço escolhe inglês, português do Brasil ou francês para o pedido, inclusive erros, descrições dos plugins e conversas escritas. Clientes sem esse cabeçalho continuam em português. O idioma informado ou guardado pelo gadget tem prioridade. Os códigos de erro e nomes de campos continuam iguais.

Para trabalhos em segundo plano, o gadget de destino tem prioridade. Um cartão compartilhado usa o idioma comum dos gadgets ou a preferência da conta se os idiomas diferirem ou não houver gadget. Sem preferência, vale o inglês. A migração 0033 define `pt-BR` nas contas existentes. Os catálogos do serviço ficam em `service/server/src/translations/`.

As letras que vieram com o francês (`è`, `ë`, `î`, `ï`, `ù`, `û`, `œ`) só vão para um gadget que diz mostrar francês, porque o firmware dele as tem. Um firmware mais antigo mostra `?` no lugar delas, então um gadget em outro idioma recebe `e`, `i`, `u` e `oe` (`drawnIn`, em `messages.ts`).

## Quem decide

- A pessoa escolhe o idioma no gadget, em **Ajustes › Idioma**: uma linha por idioma, cada um com as próprias palavras.
  Muda na hora, sem reiniciar. Um gadget fora da caixa pergunta isso antes de tudo; um que já tem rede ou conta quando
  recebe esta versão continua em português, o único idioma que havia.
- O core guarda a escolha e avisa todo mundo (a parte dos plugins chega com os plugins):
  - o código de plugin lê com `language()` e recebe `PK_EV_LANGUAGE` quando muda;
  - o serviço recebe quando o gadget se registra e em todo estado (`"language": "pt-BR"`), guarda, e informa a quem
    escreve para o gadget (`GET /api/v1/gadgets`, a ferramenta de MCP `pockon_gadgets`);
  - a [página de configuração](setup-page.pt-BR.md) abre nele;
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

## Os textos do core

`gadget/translations/en.json`, `pt-BR.json` e `fr.json`. O `python3 tools/translations.py` gera deles o `text_ids.h` (um id por
chave) e o `text_table.c`: tabelas constantes que ficam na flash, então um idioma não gasta RAM e trocar é um byte. O
código pede o texto pelo id:

```c
pk_text(fb, pk_t(TX_APP_TIMER), …);
pk_say(buf, sizeof buf, TX_DATE, weekday, month, PK_NUM(day));  // a quantidade de valores é conferida ao compilar
```

- A ordem também muda, não só as palavras: "Sat, December 20", "Sáb, 20 de dezembro" e "Samedi 20 décembre" são a mesma chave, `date`.
- O que é guardado para mostrar depois (por que uma rede falhou, por que uma atualização não entrou) é guardado como o id
  e os valores (`pk_note_t`), nunca como frase: aparece sempre no idioma de quem lê agora.
- As chaves `page.` são da página de configuração (o `design/web.py` coloca nela) e as `sim.`, do simulador. O firmware
  não carrega nenhuma das duas.
- O CI roda `python3 tools/translations.py --check`: texto faltando ou vazio, campos diferentes, caractere que as fontes
  não têm, arquivo gerado desatualizado ou português escrito no código reprovam.
- O `render_ui` desenha todas as telas em todos os idiomas nos dois formatos.

## Regras para quem faz plugin

1. **Trazer inglês e português, completos.** A ferramenta de empacotar recusa um plugin sem um dos dois, ou sem alguma
   chave num deles. Qualquer outro idioma é bem-vindo e pode vir incompleto: ponha em `translations/fr.json`, e em
   `store/fr.json` para a loja. O que ele não tem aparece em inglês.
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

Inglês e português do Brasil estão sempre completos: o CI falha quando falta um texto num deles. Todo outro idioma é da
comunidade. O texto que ele ainda não tem aparece em inglês, então um trabalho novo nunca espera tradução, e
`python3 tools/translations.py --check` lista o que falta traduzir. O que ele tem é conferido como nos outros: nenhum
texto vazio, os mesmos campos variáveis, só caracteres que as fontes têm.

Primeiro abra uma issue com o formulário "New language". Depois, um pull request para cada parte:

1. **Gadget:** `gadget/translations/<código>.json`; o código no **fim** de `LANGUAGES` em `tools/translations.py` (a
   posição nessa lista é o número que o gadget guarda); as letras necessárias nas fontes (`design/c_export.py`); e a página
   de configuração dele em `bench/ui/main/CMakeLists.txt` e `net.c`. A tela Idioma mostra o idioma sozinha, então
   `language.title`, `language.name` e `language.short` são sempre dele.
2. **Serviço:** `service/server/src/translations/<código>.json` e o lugar dele em `service/server/src/i18n.ts`, com as
   frases escritas no código (`git grep '"pt-BR": {' service/server/src`) e as palavras que ele reconhece, em
   `service/server/src/brain/`: `EMPTY` e `secret` (`memory.ts`), `CLAIMS` (`think.ts`), `listNamed` (`notes.ts`) e
   `APPS` (`gadget.ts`). Até lá, um gadget naquele idioma recebe as
   palavras do serviço em inglês; o assistente já responde uma conversa no idioma do gadget. Letras que o firmware dele
   trouxe às fontes só vão para um gadget que as tem (`drawnIn` em `messages.ts`).
3. **Painel:** `service/web/src/translations/<código>.json` e a linha dele em `languages`, em `service/web/src/lib/i18n.tsx`.
