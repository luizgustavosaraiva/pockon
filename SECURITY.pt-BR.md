# Política de segurança

[English](SECURITY.md) · **Português**

## Como relatar uma vulnerabilidade

Relate problemas de segurança em privado. Não abra issue, pull request ou discussão pública sobre eles.

Use o relato privado de vulnerabilidades do GitHub: vá na
[aba Security](https://github.com/luizgustavosaraiva/pockon/security) e escolha **Report a vulnerability**, ou abra
direto um [novo aviso privado](https://github.com/luizgustavosaraiva/pockon/security/advisories/new). Só quem mantém
o projeto consegue ver.

Um bom relato diz:

- o que é afetado (core, carregador de plugins, serviço, uma placa, uma versão ou commit);
- como reproduzir, passo a passo;
- o que um atacante consegue fazer com isso;
- uma correção ou um contorno, se você tiver.

Nunca mande tokens, senhas, credenciais de Wi-Fi ou dados pessoais reais. Troque por valores falsos.

## O que está no escopo

- **Core**: o firmware, os drivers, o Wi-Fi, a conexão com o serviço, o modo seguro e as atualizações do core.
- **Carregador de plugins**: a leitura e a instalação de um pacote de plugin, o manifesto, as capacidades e os
  limites que um plugin precisa respeitar.
- **Verificação de assinatura**: qualquer coisa que deixe um plugin ou core sem assinatura, ou alterado, rodar
  como se fosse confiável.
- **Serviço**: o servidor, as metades dos clients, a API genérica e o MCP, contas, tokens e o `SecretStore`.
- **Protocolo**: as mensagens entre o gadget e o serviço, o pareamento e como a conexão é autenticada.

Fora do escopo: as bancadas em `bench/` e os protótipos em `prototypes/` (não são código de produção), problemas
na própria plataforma de um client de terceiros, e ataques que exigem abrir o gadget e mexer na fiação. Plugins de
terceiros são responsabilidade de quem os escreveu, mas relate aqui um plugin que escapa dos limites do core: isso é
um bug do core.

## O que esperar

- Confirmamos que recebemos o relato em até 7 dias.
- Dizemos se aceitamos e qual é o plano em até 30 dias.
- Corrigimos em privado e publicamos um aviso de segurança no GitHub junto com a versão que corrige. Damos o
  crédito a você, a não ser que peça o contrário.
- Pedimos até 90 dias antes de você falar do problema em público. Se precisarmos de mais tempo, explicamos por quê.

Este é um projeto open source pequeno, mantido por voluntários, então isso são metas, não promessas. Não temos
programa de recompensa por bugs.

## Versões com suporte

O Pockon ainda não tem versão estável. Só o último commit no `main` recebe correções de segurança.
