# Publicar um plugin

[English](publishing-a-plugin.md) · **Português**

> As regras estão em [O modelo de plugins](plugin-model.pt-BR.md). Onde esta página for diferente, vale aquela.

Quando o seu plugin funcionar (veja [Criar um plugin](creating-a-plugin.pt-BR.md)), existem dois jeitos de levá-lo às
pessoas. Os dois seguem as mesmas regras, então o gadget trata os dois do mesmo jeito.

Estado: nada desta página existe ainda. Hoje um plugin é compartilhado como pasta e instalado por USB
([Plugins](plugins.pt-BR.md)). O catálogo e o serviço de assinatura estão sendo construídos. As regras abaixo são o contrato que eles vão
fazer cumprir.

## As regras que todo plugin segue

Esteja onde estiver hospedado, um plugin tem de:

1. Ter um `manifest.json` válido contra o [`schemas/manifest.schema.json`](../schemas/manifest.schema.json).
2. Trazer todos os idiomas que o core suporta, com traduções válidas contra o
   [`schemas/translations.schema.json`](../schemas/translations.schema.json) e as mesmas chaves e campos em todos os
   idiomas ([Idiomas](languages.pt-BR.md)).
3. Seguir as [regras do código de plugin](core-api.pt-BR.md#regras-do-código-de-plugin): só eventos, volta rápida,
   memória pela API, nenhum texto visível escrito no código.
4. Estar empacotado no [formato do pacote](plugin-package.pt-BR.md) e assinado.
5. Passar na conferência de desempenho: na placa de referência, nada pior que o core sem o plugin (RAM interna livre,
   tempo de quadro, tempo de uma fala).
6. Declarar a licença (`license` no manifest) e onde está o código (`source`).
7. Manter código, comentários e registros em inglês.

## Opção 1: o catálogo oficial (este repositório)

O catálogo é a lista de plugins que o gadget e o serviço oferecem às pessoas. Ele mora neste repositório como
`plugins/catalog.json`, uma entrada por plugin.

1. Abra um pull request que acrescenta a sua entrada:
   ```json
   {
     "id": "hello-bridge",
     "name": "Hello",
     "maintainers": ["seu-usuario-no-github"],
     "source": "https://github.com/voce/hello-bridge",
     "license": "Apache-2.0",
     "client": "hello",
     "provides": [],
     "requires": ["notice.show@1"]
   }
   ```
   O código pode continuar no seu próprio repositório. Um client cuja metade mora no serviço também a acrescenta em
   `clients/<id>/` (veja [Integrar um client](integrating-a-client.pt-BR.md)).
2. O CI compila o seu plugin a partir do código na tag que você indicar, confere contra as regras acima e roda no
   simulador em todas as placas.
3. Um mantenedor revisa e testa numa placa de verdade.
4. No merge, o processo de release monta o pacote, assina com a chave do projeto e anexa a uma release. Gadgets e
   serviços veem a versão nova; as pessoas atualizam quando quiserem.

Versões novas são pull requests que mudam a tag na entrada.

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
