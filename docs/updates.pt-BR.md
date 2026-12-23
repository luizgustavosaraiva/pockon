# Atualização pela internet

[English](updates.md) · **Português**

Um firmware novo chega ao gadget sem cabo. O serviço não guarda firmware: ele lê a release mais nova do projeto no
GitHub e avisa cada gadget. O gadget baixa o arquivo direto do GitHub, confere e reinicia nele.

## Fazendo uma release

1. Suba uma tag como `v0.2.0` (`git tag v0.2.0 && git push origin v0.2.0`).
2. O [`release.yml`](../.github/workflows/release.yml) compila o firmware de cada placa com essa versão dentro
   (`POCKON_VERSION`, que o `bench/ui/CMakeLists.txt` usa como versão do app) e publica uma Release no GitHub com:
   - `pockon-<id da placa>-<versão>.bin`, um por placa (o id é o do `boards/*/*/board.json`);
   - `manifest.json`: `{"version": "0.2.0", "boards": {"waveshare-154": {"file": "…", "size": 1234, "sha256": "…"}}}`.
3. Em até 10 minutos todo serviço vê a release (`RELEASES_EVERY_S`, a partir de `RELEASES_API`). O `/api/health`
   mostra a versão mais nova que ele conhece e, se a leitura falhou, o motivo.

Um build feito no computador tem a próxima versão em desenvolvimento: depois da tag `v0.2.0` ela é `0.2.1-dev`. Ela
fica à frente da release mais nova, então o gadget de quem desenvolve não recebe a oferta dela, e atrás da próxima:
quando sair a `v0.2.1` ela é oferecida (`0.2.1-dev` < `0.2.1` no semver). Sem as tags do git (uma cópia dos arquivos)
ela é `0.0.0-dev`.

## O que a pessoa vê

- **No gadget:** um ícone amarelo na barra de status e a versão em **Ajustes › Atualizar**, com o tamanho e o tempo
  que leva. **Atualizar** começa, **Depois** deixa para depois. Durante o download a tela mostra o progresso.
  Nada começa sozinho. As telas são a 15 e a 16 do design system ([telas](design-system.pt-BR.md#telas)).
- **No painel:** "0.2.0 disponível" ao lado da versão e um botão **Atualizar para a 0.2.0**. O gadget fica sabendo na
  hora (ele está esperando no serviço) e o card acompanha: enviado, baixando, pronto ou falhou, em palavras.

## No gadget

Quem faz o trabalho é o core ([`gadget/src/cloud.c`](../gadget/src/cloud.c)). O port da placa só lê, grava e reinicia
([`pockon/port.h`](../gadget/include/pockon/port.h)):

1. A resposta de status traz `update {version, url, size, sha256}` quando existe versão mais nova para a placa do
   gadget, e `install: true` quando o painel pediu.
2. O download segue o redirecionamento do GitHub e grava na **outra partição de app** conforme chega, conferindo o
   tamanho e calculando o SHA-256 ([`sha256.c`](../gadget/src/sha256.c)). Tamanho ou hash errado interrompe: nada muda
   e a tela diz por quê.
3. Com o download certo, o gadget reinicia na versão nova **em teste**. Ela fica quando chega ao serviço, ou depois de
   60 segundos rodando.
4. Se a versão nova reiniciar antes disso (travou, ou nem ligou), o bootloader volta para a anterior
   (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`). O gadget então diz "A 0.2.0 não ligou" e avisa o serviço, que mostra
   no painel.

## Testes

- `bun run test` em `service/server`: oferta, o botão do painel, progresso e falhas, contra um GitHub falso
  ([`test/fake-github.ts`](../service/server/test/fake-github.ts)).
- `bun sim/test.ts`: o core de verdade no [simulador](../sim/) atualiza a partir desse GitHub falso, recusa um arquivo
  cujo hash não confere e volta sozinho de uma versão que não liga. O simulador faz o papel do bootloader: uma imagem
  que começa com `PKSIM-BROKEN` nunca se confirma.
- `gadget/tests/test_sha256.c`: o hash contra os vetores da norma.

## Ainda não

- Um **canal de desenvolvimento** (um build do `main` a cada push) para quem testa.
- **Imagens assinadas**, antes da primeira release pública. Hoje o hash vem da release por HTTPS.
- Builds para a placa Spotpear: hoje só a Waveshare tem projeto de firmware.
