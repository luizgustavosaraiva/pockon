# Pacote do plugin

[English](plugin-package.md) · **Português**

Um plugin é um arquivo, `<id>.pockon`. Este documento descreve o que vai dentro dele, como ele é montado a partir de
uma pasta de código e como o core o instala. Os termos (bridge, extension, capability, assets, translations) estão
em [Conceitos](concepts.pt-BR.md).

Estado: rascunho. O que foi testado no gadget de verdade está marcado como **testado**; o resto é o desenho a
construir.

## Pasta de código

É o que o autor escreve. A ferramenta `pockon pack` transforma a pasta no pacote.

```
agentes-chat/
├── manifest.json
├── bridge/                 C ou Rust; vira um ELF
├── extensions/
│   └── avatar-video/       uma pasta por extension, cada uma vira o próprio ELF
├── assets/
│   ├── face-idle.h264
│   ├── face-talking.h264
│   └── logo.png            convertida para o formato do painel ao empacotar
└── translations/
    ├── en.json
    └── pt-BR.json
```

## Manifest

```json
{
  "id": "agentes-chat",
  "name": "agentes.chat",
  "version": "0.1.0",
  "chip": "esp32s3",
  "core_api": "1.0",
  "bridge": { "client": "agentes-chat", "code": "bridge" },
  "extensions": [
    { "id": "avatar-video", "code": "extensions/avatar-video", "provides": ["agent.avatar_video@1"] }
  ],
  "requires": ["voice.talk@1", "notice.show@1", "display.video@1"],
  "optional": ["band.heart_rate@1"],
  "psram_budget_kb": 512,
  "languages": ["en", "pt-BR"]
}
```

| Campo | Significado |
|---|---|
| `id` | Único, minúsculo, com hífens. Dá nome ao arquivo e à pasta no gadget. |
| `version` | A versão do plugin (semver). |
| `chip` | O chip para o qual o código foi compilado. Um plugin serve a todas as placas com esse chip. |
| `core_api` | A versão da API do core que o código precisa: mesma principal, pelo menos esta secundária. |
| `bridge` | Existe no plugin de um client. `client` é o id da metade do client no serviço. |
| `extensions` | O código de cada extension e as capabilities que ela oferece. |
| `requires` | Capabilities que precisam existir, ou o core recusa a instalação. |
| `optional` | Capabilities que o plugin usa quando existem e esconde quando não existem. |
| `psram_budget_kb` | O máximo de PSRAM que o código do plugin pode alocar. O core faz cumprir. |
| `languages` | Tem de listar todos os idiomas que o core suporta (veja [Idiomas](languages.pt-BR.md)). |

## O arquivo do pacote

A ferramenta grava um arquivo binário único, com um cabeçalho fixo, um índice, as entradas e uma assinatura:

```
cabeçalho    marca "PKON", versão do formato, tamanho total
índice       uma linha por entrada: tipo, caminho, posição, tamanho, crc32
entradas     manifest.json, código (um ELF por bridge ou extension), assets, traduções (compiladas)
assinatura   ECDSA P-256 sobre tudo acima
```

- **O código** é um ELF relocável, carregado na PSRAM pelo carregador de ELF do core. **Testado**: uma bridge em C e
  outra em Rust, cada uma no próprio pacote, lidas da flash, conferidas por CRC e pela versão da API do core, fizeram
  30 de 30 falas sem recompilar o firmware.
- **As traduções** são compiladas de JSON para uma tabela compacta (chaves em ordem, um bloco de textos), para o core
  achar as chaves sem ler JSON.
- **As imagens** são convertidas para o formato de pixel do painel ao empacotar, então o gadget nunca decodifica PNG.
- **O vídeo** continua em H.264 e é tocado pela capability `display.video` do core.

## Como o core instala

1. **Receber.** Pelo USB (site de instalação) ou pelo Wi-Fi (serviço), numa área de espera na flash. O pacote nunca é
   carregado inteiro na memória.
2. **Conferir.** Assinatura, chip, `core_api`, capabilities exigidas, idiomas, espaço livre. Qualquer falha para
   aqui: a versão anterior continua rodando e a tela diz o que está errado e como resolver. **Testado**: uma área
   vazia e um pacote com um byte trocado foram recusados, com o motivo.
3. **Colocar no lugar.** Código, assets e traduções vão para a pasta do plugin na área de plugins. A versão anterior
   fica até a nova provar que funciona.
4. **Confirmar.** Depois que o gadget liga e roda com a versão nova, ela vira a atual e a antiga é apagada. Se a nova
   travar ao ligar, o core volta para a antiga.

## Onde as coisas ficam no gadget

A flash fora dos dois espaços do core é uma área de plugins (uns 7,9 MB numa placa de 16 MB), com um sistema de
arquivos pequeno:

```
/plugins/agentes-chat/
    manifest.json
    code/bridge.elf
    code/avatar-video.elf
    assets/...
    translations/en.bin, pt-BR.bin
/plugins/agentes-chat.previous/   a última versão, até a nova ser confirmada
/staging/                         um pacote sendo recebido
```

Não existe tamanho fixo por plugin: o limite é o espaço livre da placa, que o core informa ao serviço e mostra na
tela. O sistema de arquivos ainda não foi testado; o teste usou uma partição crua de 1 MB.

## Assinaturas e modo desenvolvedor

- Os plugins oficiais são assinados com a chave do projeto. Uma plataforma pode ter o plugin assinado por nós e
  servir dos próprios servidores: toda origem serve o mesmo arquivo assinado.
- No modo desenvolvedor, o gadget aceita também a chave de quem faz o próprio plugin no próprio serviço. A tela
  mostra que o modo desenvolvedor está ligado.
