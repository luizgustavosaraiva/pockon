# Licenças

[English](LICENSING.md) · **Português**

O Pockon é código aberto. O gadget e o serviço usam a **GNU AGPL-3.0**, e aquilo com que se faz um plugin usa a
**Apache License 2.0**. Esta página explica. O que vale são as próprias licenças.

## O que está em cada uma

| Parte | Licença |
|---|---|
| Tudo o que não está listado abaixo: o firmware (`gadget/`, `bench/ui/`), o simulador, o serviço e o painel (`service/`), o design, o site e a documentação | [AGPL-3.0-only](LICENSE), com a [permissão adicional](NOTICE) do `NOTICE` |
| O kit de plugins: `gadget/include/pockon/plugin.h`, `plugin_lent.h`, `package.h`, `permissions.h`, `clip.h` e `signing_key.h`, `tools/plugin.py` e `schemas/` | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| Os plugins em `plugins/`, cada um pelo `license` do seu manifest: Apache-2.0, menos o `plugins/agentes-chat`, AGPL-3.0-only | veja cada `manifest.json` |
| Os experimentos de plugin: `bench/plugin-client`, `bench/plugin-elf`, `bench/plugin-rust` e `bench/rust` | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| Os exemplos de código dentro da documentação | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| Código e arte que vieram de outros projetos | as licenças deles, listadas no [`NOTICE`](NOTICE) |

O nome, o logo e o som do Pockon não fazem parte de nenhuma dessas licenças: [Marca](TRADEMARKS.pt-BR.md).

## O que você pode fazer

| Você quer... | |
|---|---|
| Usar o Pockon em casa ou numa empresa, em quantos gadgets quiser | Sim, de graça |
| Hospedar para outras pessoas e cobrar por isso | Sim |
| Vender gadgets com o Pockon neles | Sim: diga que ele está sob a AGPL e onde está o código |
| Cobrar por instalação, suporte ou treinamento | Sim |
| Mudar para uso próprio | Sim, e ninguém precisa ver |
| Entregar ou vender uma versão mudada, ou deixar outras pessoas usarem uma pela rede | Sim, e você oferece a essas pessoas o código inteiro dela, sob a AGPL |
| Fazer um plugin | Sim, com qualquer licença, inclusive fechada |
| Entregar uma versão mudada sem o código | Não. Pergunte ao mantenedor sobre outros termos |

## Plugins

Um plugin que fala com o Pockon só pela interface de plugins é uma obra própria, e quem o fez escolhe a licença. O mesmo
vale para o que fala com o serviço pela API ou por MCP. O `NOTICE` diz isso nos termos da licença.

## Versões de antes

O Pockon usou a Apache License 2.0 até 31/12/2026, incluindo o firmware 0.3.28. Essas versões continuam sob ela. O que
foi contribuído sob ela antes da mudança mantém o direito autoral de quem fez e aquela licença, e faz parte das versões
AGPL como a Apache permite.

## Contribuir

Quem contribui aceita uma vez um [Contrato de Licença de Contribuição](CLA.pt-BR.md). O direito autoral do seu trabalho
continua seu. [Como contribuir](CONTRIBUTING.pt-BR.md#licença) explica como.
