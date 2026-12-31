# Como contribuir com o Pockon

[English](CONTRIBUTING.md) · **Português**

Obrigado por ajudar. O Pockon roda em aparelhos pequenos que as pessoas carregam o dia todo, então as regras daqui
existem por um motivo: uma contribuição nunca pode deixar o gadget pior. Leia esta página uma vez antes do seu
primeiro pull request.

Ao participar, você concorda em seguir o [Código de Conduta](CODE_OF_CONDUCT.md). Problemas de segurança são
informados em particular, como descrito no [SECURITY.md](SECURITY.md), nunca numa issue pública.

## Formas de contribuir

| Você quer... | Comece por aqui |
|---|---|
| Informar um bug | abra uma issue com o modelo de bug: placa, versão do core, o que você fez, o que a tela mostrou |
| Acrescentar suporte a uma placa | [Acrescentar uma placa](docs/adding-a-board.pt-BR.md) |
| Ligar a sua plataforma ao gadget | [Integrar um client](docs/integrating-a-client.pt-BR.md) e [Criar um plugin](docs/creating-a-plugin.pt-BR.md) |
| Acrescentar uma função para todas as plataformas | uma extension ([Criar um plugin](docs/creating-a-plugin.pt-BR.md)); mudança no core só quando uma extension não resolve |
| Melhorar a documentação | edite o arquivo em inglês e o `.pt-BR.md` dele no mesmo pull request |
| Traduzir | hoje o core suporta inglês e português; abra uma issue com o formulário "New language" e espere a resposta antes de começar |
| Sugerir uma melhoria | abra uma issue com o formulário "Improvement", ou uma discussão quando ainda for só uma ideia |

Para qualquer coisa maior que uma correção de bug, abra uma issue antes e descreva o que quer fazer. Isso evita
escrever código que não pode entrar.

## As regras

### 1. O desempenho de hoje é o piso

Nada entra se a tela, o áudio, o tempo de resposta, a memória ou a bateria piorarem numa placa de verdade. Pull
requests que mexem no core, numa placa ou num plugin trazem medidas de antes e depois, na placa de referência
(Waveshare ESP32-S3-LCD-1.54) e na placa que mudam:

| Medida | De onde vem |
|---|---|
| RAM interna livre, e o mínimo dela | o registro de minuto do core na porta serial |
| Tempo de quadro | o mesmo registro |
| Ligar até conectar | o mesmo registro |
| Tempo de uma fala | `bench/network`, ou uma conversa de verdade |
| Tamanho do binário | `idf.py size` |

Uma piora pequena só pode ser aceita quando o pull request explica o que as pessoas ganham em troca, e um mantenedor
concorda.

### 2. O CI tem de passar

Todo pull request roda as verificações de [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Pull request com
verificação falhando não é revisado.

| Verificação | O que garante |
|---|---|
| `firmware` | todos os projetos de firmware compilam com o ESP-IDF v6.1.1 |
| `rust-plugins` | os plugins em Rust continuam compilando e ligando sem símbolos indefinidos |
| `service` | o código do serviço compila (hoje, os protótipos em TypeScript e Go) |
| `tools` | os testes das ferramentas (hoje, o empacotador) passam |
| `docs` | todos os links funcionam, todo documento tem a versão em português, esquemas e arquivos de placa validam |

Conforme o core for extraído, o CI ganha os testes do simulador: todas as telas, em todas as placas e perfis de
teste, nos dois idiomas. Um pull request no core tem de passar em todos.

### 3. O core só muda quando precisa

O core é compartilhado por todas as plataformas, então ele cresce devagar:

- O que só uma plataforma precisa fica no plugin dela.
- Uma função que várias plataformas poderiam usar começa como extension. Ela só passa para o core depois de provar
  que funciona e de os mantenedores concordarem.
- O core aceita pull requests de suporte a hardware, código com tempo crítico (áudio, rádio), interrupções e acesso à
  flash, porque isso não pode ser feito com segurança de dentro de um plugin.
- Uma mudança na API do core (`gadget/include/pockon/plugin.h`) segue o [versionamento](#versionamento): acréscimos no
  fim sobem a versão secundária; qualquer outra coisa sobe a principal e precisa de uma issue combinada antes.

### 4. Os testes vêm junto com a mudança

- Correções de bug vêm com um teste que falha antes da correção, quando o bug pode ser reproduzido fora do aparelho.
- Comportamento novo vem com testes: testes unitários para ferramentas e serviço, testes do simulador para telas e
  para o core.
- O que depende do hardware e não roda no CI vem com uma lista do teste no aparelho no pull request: o que você
  testou, em qual placa, e o resultado.

### 5. Tudo na tela

Nenhum estado preso nem falha muda. Quando algo dá errado, o gadget mostra o que aconteceu e como resolver, nos dois
idiomas. A revisão confere isso.

### 6. Código em inglês, documentação nos dois idiomas

- Código, nomes, comentários, registros e mensagens de commit em inglês.
- Todo texto visível vem dos arquivos de tradução, completos em inglês e português ([Idiomas](docs/languages.pt-BR.md)).
- A documentação é escrita em inglês com a versão em português (`arquivo.md` e `arquivo.pt-BR.md`), atualizadas no
  mesmo pull request. Se você não escreve um dos dois idiomas, diga no pull request e um mantenedor ajuda.

### 7. Nada de segredos nem dados pessoais

Nunca faça commit de tokens, chaves, senhas, nomes de rede Wi-Fi, IPs da sua rede ou dados pessoais de alguém. Use
exemplos como `192.0.2.1` e `example.com`.

## Como fazer um pull request

1. Faça um fork do repositório e crie um branch a partir do `main`.
2. Faça a mudança, pequena e focada: um assunto por pull request.
3. Rode as verificações na sua máquina (abaixo).
4. Escreva os commits no estilo [Conventional Commits](https://www.conventionalcommits.org/) (`fix:`, `feat:`,
   `docs:`, `perf:`, `test:`, `chore:`) e assine com o
   [Developer Certificate of Origin](https://developercertificate.org/) usando `git commit -s`.
5. Abra o pull request e preencha o modelo, incluindo as medidas e a lista do teste no aparelho quando couberem.
6. Um mantenedor revisa. Mudanças no core, em placas e em esquemas precisam da aprovação de um mantenedor
   ([CODEOWNERS](.github/CODEOWNERS)). Espere perguntas: é assim que o gadget continua funcionando para todos.

## Como os pull requests entram

O `main` é protegido. Ninguém envia direto para ele, nem os mantenedores: toda mudança passa por um pull request. O
GitHub faz cumprir estas regras, então um pull request que não as cumpre não pode entrar:

| Regra | Por quê |
|---|---|
| Todas as verificações do CI passam: `Firmware (ESP-IDF)`, `Rust plugins (Xtensa)`, `Service prototypes (Bun, Go)`, `Tools (Python)`, `Docs and schemas`, `PR rules` | nada que quebre um build, um teste ou a documentação chega ao `main` |
| O título segue o Conventional Commits (`fix(core): ...`, `docs: ...`) | o título vira a mensagem do commit no `main` e alimenta o changelog |
| Todo commit é assinado (`git commit -s`) | o Developer Certificate of Origin: você tem o direito de contribuir com o código |
| Uma revisão aprovando, de um code owner | alguém que conhece aquela parte do gadget olhou |
| Um envio novo descarta as aprovações anteriores | o que foi aprovado é o que entra |
| Toda conversa da revisão está resolvida | nenhuma pergunta fica para trás |
| O branch está em dia com o `main` | o CI rodou contra o que o `main` vai virar de fato |
| Só squash merge, histórico linear | um commit por pull request no `main`, fácil de ler e de desfazer |

Depois do merge, o branch é apagado sozinho.

### Etiquetas e ciclo de vida

- Toda issue começa por um dos [formulários](https://github.com/luizgustavosaraiva/pockon/issues/new/choose), que já dá
  a etiqueta (`bug`, `translation`, `enhancement`, `board`, `plugin`). Uma conferência automática
  responde o que está certo e o que falta. Edite a issue e a resposta se atualiza; ela fica com `needs info` até ter
  tudo. Depois um mantenedor lê.
- Uma issue com `good first issue` é um bom lugar para começar. Comente nela antes de começar, para duas pessoas não
  fazerem o mesmo trabalho.
- Um pull request sem atividade do autor por 30 dias depois de um pedido de revisão pode ser fechado. Ele pode ser
  reaberto quando quiser.

## Rodar as verificações na sua máquina

```sh
# Documentação: links, versões em português, esquemas
python3 tools/check_docs.py

# Testes do empacotador
python3 -m unittest discover -s bench/tools

# Firmware (depois de instalar o ESP-IDF v6.1.1 e carregar o export.sh dele)
cd bench/plugin-client && idf.py build
```

O README de cada pasta diz como compilar e testar o que está nela.

## Versionamento

- **Core:** semver. A API do core tem a própria versão (`PK_API_MAJOR.PK_API_MINOR`), para os plugins saberem o que
  podem usar.
- **Protocolo:** um número inteiro, negociado no `hello` e no `ready` ([Protocolo](docs/protocol.pt-BR.md)).
- **Plugins:** semver, declarado em cada manifest ([Publicar um plugin](docs/publishing-a-plugin.pt-BR.md)).

## Licença

O Pockon usa a [GNU AGPL-3.0](LICENSE), e o kit de plugins a [Apache License 2.0](LICENSES/Apache-2.0.txt):
[Licenças](LICENSING.pt-BR.md) diz qual parte usa qual. A sua contribuição é publicada sob a licença da parte que ela muda.

Você também aceita, uma vez, o [Contrato de Licença de Contribuição](CLA.pt-BR.md). O direito autoral do seu trabalho
continua seu, e você deixa o mantenedor licenciar também em outros termos, inclusive comerciais. No seu primeiro pull
request um comentário pede o aceite: você responde com uma frase, e a verificação `CLA` fica verde. A sua assinatura
(`git commit -s`) certifica que você tem o direito de enviar cada commit.
