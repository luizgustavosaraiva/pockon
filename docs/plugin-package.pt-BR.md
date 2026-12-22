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
├── icon.txt            16 linhas de 16 letras
├── translations/
│   ├── en.json
│   └── pt-BR.json
└── assets/             opcional: qualquer arquivo, lido pelo código com `asset`
```

## Manifesto

```json
{ "id": "dice", "version": "1.0.0", "ram_kb": 0 }
```

| Campo | O que é |
|---|---|
| `id` | Único: letras minúsculas, números e traços, até 23 |
| `version` | Três números |
| `ram_kb` | O máximo de memória externa que o código pode pedir, até 2048. O core garante. 0 quando não está |

O nome que a pessoa vê é o texto `name` das traduções. O chip e a versão da API são escritos pela ferramenta. O esquema
é o [`manifest.schema.json`](../schemas/manifest.schema.json).

## O arquivo

Little-endian; as structs em C estão em [`package.h`](../gadget/include/pockon/package.h).

| | Tamanho | O que tem |
|---|---|---|
| Cabeça | 96 bytes | `PKON`, formato 1, número de partes, tamanho total, CRC-32 da cabeça e da tabela, versão da API, chip, `ram_kb`, id, versão, nome em inglês |
| Tabela | 44 bytes por parte | tipo, nome, posição, tamanho, CRC-32 |
| Partes | em passos de 16 bytes | o código (um ELF, relocável), uma tabela de textos por idioma, o ícone, os assets |

- **Código**: compilado para rodar em qualquer endereço, e sem símbolos. O dado de exemplo tem 1,9 KB.
- **Textos**: chave, texto, chave, texto, cada um terminado por um byte zero.
- **Ícone**: as 256 letras do `icon.txt`: `.` nada, `#` a cor do texto, `y` amarelo, `o` laranja, `r` vermelho, `s`
  prata, e `d`, `g` e `k` cinzas, do claro ao escuro.

## Na flash

A área dos plugins é a partição `storage`: 6,9 MB, fora dos dois espaços do firmware. Os pacotes começam em passos de
64 KB, até 8. Não há sistema de arquivos nem índice: o core encontra cada cabeça no seu passo.

A cabeça é gravada por último, então um pacote que não chegou inteiro não existe. Remover um apaga a cabeça dele.

## Depois

- **Assinatura** (ECDSA P-256 do arquivo inteiro), com um modo desenvolvedor para os seus próprios. O formato 1 não tem.
- **A parte de um client**: com qual metade do serviço ele fala, para o plugin do agentes.chat.
- **Requer e oferece** no manifesto, para dizer antes de instalar qual capability falta.
