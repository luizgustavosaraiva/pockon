# Publicar um plugin

[English](publishing-a-plugin.md) · **Português**

> As regras estão em [O modelo de plugins](plugin-model.pt-BR.md). Onde esta página for diferente, vale aquela.

Quando o seu plugin funcionar (veja [Criar um plugin](creating-a-plugin.pt-BR.md)), existem dois jeitos de levá-lo às
pessoas. Os dois seguem as mesmas regras, então o gadget trata os dois do mesmo jeito.

**Você não assina nada.** Para a loja, o GitHub assina sozinho depois da revisão. Para dar um plugin a alguém, basta o arquivo:
o **Enviar arquivo** do painel aceita, e a pessoa vê quem fez e o que ele pede.

Estado: a opção 1 está construída e começa no primeiro merge na `main` depois que a chave do projeto estiver nos segredos do
repositório. Da opção 2, enviar o arquivo funciona; o resto está planejado.

## As regras que todo plugin segue

Esteja onde estiver hospedado, um plugin tem de:

1. Ter um `manifest.json` válido contra o [`schemas/manifest.schema.json`](../schemas/manifest.schema.json).
2. Trazer todos os idiomas que o core suporta, com traduções válidas contra o
   [`schemas/translations.schema.json`](../schemas/translations.schema.json) e as mesmas chaves e campos em todos os
   idiomas ([Idiomas](languages.pt-BR.md)).
3. Seguir as [regras do código de plugin](core-api.pt-BR.md#regras-do-código-de-plugin): só eventos, volta rápida,
   memória pela API, nenhum texto visível escrito no código.
4. Estar empacotado no [formato do pacote](plugin-package.pt-BR.md). A assinatura da loja não é você quem faz.
5. Passar na conferência de desempenho: na placa de referência, nada pior que o core sem o plugin (RAM interna livre,
   tempo de quadro, tempo de uma fala).
6. Declarar a licença (`license` no manifest) e onde está o código (`source`).
7. Manter código, comentários e registros em inglês.

## Opção 1: a loja

A loja é o que todo painel do Pockon mostra em **Plugins**. O código dos plugins dela fica em `plugins/`, uma pasta para cada.

1. Abra um pull request com a sua pasta, `plugins/<id>/` ([Criar um plugin](creating-a-plugin.pt-BR.md)).
2. Um mantenedor revisa e testa numa placa de verdade.
3. No merge, o [workflow Store](../.github/workflows/store.yml) compila, assina com a chave do projeto e põe na release `store` do
   repositório. A chave é um segredo que só esse workflow, na `main`, lê, num job separado da compilação.
4. Todo serviço lê a loja a cada 10 minutos: o plugin aparece, e quem tem uma versão mais antiga vê **Atualizar**.

Uma versão nova é um pull request que sobe o `version` do manifest. Uma versão publicada nunca muda: com o mesmo número, o
workflow avisa e mantém o arquivo antigo. Tirar a pasta tira o plugin da loja.

Um serviço próprio também lê a loja deste projeto. O `RELEASES_API` aponta para outro repositório; o que ele compila não é
assinado por este projeto, e a pessoa é avisada.

## Opção 2: os seus próprios servidores

Uma plataforma pode preferir hospedar o próprio plugin (para lançar no próprio ritmo, por exemplo). Funciona, desde
que o arquivo seja o mesmo tipo de pacote:

- **Assinado pelo projeto:** abra o mesmo pull request da opção 1. Depois da revisão, o pacote assinado pode ser
  servido também dos seus servidores, e a entrada do catálogo lista a sua URL como origem extra. Os gadgets tentam as
  origens em ordem e aceitam o arquivo de qualquer uma, porque a assinatura é a mesma.
- **Assinado com a sua própria chave:** para os seus gadgets ou os da sua empresa. A pessoa liga o modo desenvolvedor
  no gadget e acrescenta a sua chave pública; o gadget passa a aceitar pacotes assinados com ela e mostra que o modo
  desenvolvedor está ligado. O catálogo oficial não lista esses pacotes.

Nos dois casos, o manifest, as traduções, as regras de código e o formato do pacote são os mesmos. Um plugin que não
segue essas regras é recusado pelo gadget, venha de onde vier, e o gadget diz por quê.

## Versões e compatibilidade

- Use semver no `version`. Mudanças que quebram para as pessoas (funções removidas, ajustes mudados) sobem a versão
  principal.
- O `core_api` diz de qual core o seu código precisa. Deixe o mais baixo que puder, para gadgets mais antigos ainda
  instalarem o seu plugin.
- Se você oferece uma capability, nunca mude a tabela de funções dela de um jeito que quebre quem a usa: acrescente no
  fim, ou ofereça uma versão principal nova ao lado da antiga.

## Tirar um plugin do catálogo

Os mantenedores de um plugin podem pedir a remoção por pull request. Os mantenedores do projeto removem um plugin que
quebra as regras ou põe pessoas em risco, e dizem por quê no pull request. Os gadgets que já têm o plugin continuam
com ele até a pessoa remover, e o serviço avisa.
