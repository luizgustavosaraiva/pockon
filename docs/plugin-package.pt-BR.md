# Pacote do plugin

[English](plugin-package.md) · **Português**

> As regras estão em [O modelo de plugins](plugin-model.pt-BR.md). Onde esta página for diferente, vale aquela.

Um plugin é um arquivo só, `<id>.pockon`, que o [`tools/plugin.py`](../tools/plugin.py) faz a partir de uma pasta. Como
o core o carrega está em [Plugins](plugins.pt-BR.md); como escrever um, em
[Criar um plugin](creating-a-plugin.pt-BR.md).

## Pasta de código

```
dice/
├── manifest.json
├── main.c              e qualquer outro .c ao lado
├── icon.png            o ícone da própria plataforma ou do app; ou icon.txt, 16 linhas de 16 letras
├── translations/
│   ├── en.json
│   └── pt-BR.json
├── translator.js       opcional: o que roda no serviço, entre a plataforma e o plugin (translators.pt-BR.md)
└── assets/             opcional: qualquer arquivo, lido pelo código com `asset`; os .wav são os sons dele
```

## Manifesto

```json
{
  "id": "level",
  "version": "1.0.0",
  "author": "Pockon",
  "license": "Apache-2.0",
  "permissions": ["motion:read"],
  "ram_kb": 0
}
```

| Campo | O que é |
|---|---|
| `id` | Único: letras minúsculas, números e traços, até 23 |
| `version` | Três números |
| `author` | Quem fez, até 27 letras. O gadget guarda junto com o pacote |
| `permissions` | O que ele usa do gadget ([abaixo](#permissões)). Nenhuma quando não está |
| `connect` | A plataforma com que ele fala, para o serviço ([Conectar uma plataforma](connecting-a-platform.pt-BR.md), [Tradutores](translators.pt-BR.md)). Precisa de `messages:send` ou `messages:receive` |
| `ram_kb` | O máximo de memória externa que o código pode pedir, até 2048. O core garante. 0 quando não está |
| `license`, `source` | Para quem lê a pasta; o gadget não recebe |

O nome que a pessoa vê é o texto `name` das traduções. O chip e a versão da API são escritos pela ferramenta. O esquema
é o [`manifest.schema.json`](../schemas/manifest.schema.json).

## Permissões

Cada uma é uma área e uma ação. O gadget mostra todas antes de o plugin rodar pela primeira vez, e o core não empresta
nada que não foi permitido.

| Permissão | Deixa o plugin |
|---|---|
| `messages:send` | mandar para a plataforma dele, com o `ask` |
| `messages:receive` | receber o que a plataforma dele manda, também fechado |
| `notices:show` | pôr um aviso na tela, com o som, ou abrir a dele quando a pessoa está livre |
| `talk:answer` | receber, em palavras, o que a pessoa diz segurando a tela dele |
| `voice:play` | falar |
| `motion:read` | ler o sensor de movimento |
| `home:replace` | ser escolhido como tela de Início |
| `settings:add` | ter uma linha dele em Ajustes, que abre uma tela do plugin |
| `background:run` | ficar na memória enquanto está fechado |

Uma versão nova que pede o mesmo ou menos segue sem pergunta. Uma que pede mais, ou que perdeu a assinatura, espera a
pessoa de novo. Um pacote que cita uma permissão que este core não conhece não é carregado: "Precisa de um Pockon mais
novo".

A lista é um arquivo só, o [`permissions.h`](../gadget/include/pockon/permissions.h), lido pelo core e pela ferramenta.

**Planejadas**, cada uma quando o primeiro plugin precisar: `sounds:replace` (os do gadget inteiro; os [sons próprios](#sons) não precisam de nenhuma), `quick:replace`, `lock:replace`, `settings:replace`. Os Ajustes do próprio core ficam
sempre ao alcance.

## Assinatura

Um pacote assinado termina com 80 bytes: `PKSG`, o começo da chave pública, e uma assinatura ECDSA P-256 sobre o SHA-256
de tudo que vem antes. O gadget confere sozinho, com a chave pública do projeto dentro do firmware
([`signing_key.h`](../gadget/include/pockon/signing_key.h)).

| Pacote | O que a pessoa vê |
|---|---|
| Assinado pelo projeto | "Revisado pelo Pockon", o que ele pede, e um **Permitir** amarelo |
| Sem assinatura, assinado por outra chave, ou mudado depois | Quem fez, que o Pockon não revisou, e o que ele pede |

Assim os plugins da própria pessoa rodam sem chave nenhuma, depois de um sim bem claro. A chave privada nunca está no
repositório:

```sh
python tools/plugin.py sign level.pockon --key <a chave>.pem
python tools/plugin.py show level.pockon
```

## O arquivo

Little-endian; as structs em C estão em [`package.h`](../gadget/include/pockon/package.h).

| | Tamanho | O que tem |
|---|---|---|
| Cabeça | 128 bytes | `PKON`, formato 2, número de partes, tamanho, CRC-32 da cabeça e da tabela, versão da API, chip, `ram_kb`, id, versão, nome em inglês, autor, tamanho da assinatura |
| Tabela | 44 bytes por parte | tipo, nome, posição, tamanho, CRC-32 |
| Partes | em passos de 16 bytes | o código (um ELF, relocável), uma tabela de textos por idioma, o ícone, os assets, e uma vazia para cada permissão |
| Assinatura | 80 bytes | só quando assinado ([acima](#assinatura)) |

- **Código**: compilado para rodar em qualquer endereço, e sem símbolos. O dado de exemplo tem 1,9 KB.
- **Textos**: chave, texto, chave, texto, cada um terminado por um byte zero.
- **Ícone**, como imagem: a ferramenta transforma o `icon.png` (um quadrado de 128 a 1024 px, 8 bits por canal) em duas partes de
  128 × 128, uma pronta para a tela e um PNG para o painel, uns 40 KB ao todo. O Pockon desenha em cada tamanho, sobre
  preto, com os cantos cortados. Nada para redesenhar: é o ícone que as pessoas já conhecem.
- **Ícone**, como pixel art: as 256 letras do `icon.txt`: `.` nada, `#` a cor do texto, `y` amarelo, `o` laranja, `r` vermelho, `s`
  prata, e `d`, `g` e `k` cinzas, do claro ao escuro.

## Sons

Um `.wav` em `assets/` é um som do plugin: 24 kHz, mono, 16 bits, até 5 segundos, 48 KB por segundo. A ferramenta recusa
qualquer outro e diz como converter. Tocam direto da flash, no volume da pessoa, nunca por cima de uma voz.

- `play` toca um enquanto uma tela do plugin está aberta.
- `sound_for` dá um a um momento de que o core cuida: um toque, o começo da escuta, um aviso do plugin.
- Fora das telas e dos avisos do plugin, o gadget soa como sempre.

## Na flash

A área dos plugins é a partição `storage`: 6,9 MB, fora dos dois espaços do firmware. Os pacotes começam em passos de
4 KB. Não há sistema de arquivos nem índice: o core encontra cada cabeça no seu passo.

**Não há um número fixo de plugins.** Um só pode tomar a área toda, ou muitos pequenos podem dividi-la. O espaço é
conferido antes de gravar qualquer coisa, e o que não cabe é recusado, dizendo quanto falta.

A cabeça é gravada por último, então um pacote que não chegou inteiro não existe. Uma versão nova vai ao lado da que ela
substitui, que sai depois; quando as duas não cabem, a antiga sai antes. Remover um plugin apaga a cabeça dele.

## Depois

- **Um mapa** que diz como as mensagens da plataforma viram as dele
  ([O modelo de plugins](plugin-model.pt-BR.md#mensagens-quem-traduz)).
- **Requer e oferece** no manifesto, para dizer antes de instalar qual capability falta.
