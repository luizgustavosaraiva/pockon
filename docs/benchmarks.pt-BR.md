# Benchmarks

[English](benchmarks.md) · **Português**

Medidas de dezembro de 2026 que sustentam as [Decisões](decisions.pt-BR.md). O serviço foi medido numa workstation;
tudo sobre plugins foi medido numa placa Waveshare ESP32-S3 de verdade (16 MB de flash, 8 MB de PSRAM), ligada no
USB. O código de cada medida está em `bench/` (gadget) e `prototypes/` (serviço).

## Resumo

| Pergunta | Resposta |
|---|---|
| O serviço em TypeScript aguenta muitos gadgets? | 10 mil numa máquina só, 0 falhas, 82 MB, 32% de um núcleo |
| O que limita o serviço? | O Postgres esperando o disco a cada commit, não a linguagem |
| Rodar código de plugin da PSRAM custa velocidade? | Não, custa o mesmo que código no firmware, e não usa RAM interna |
| Quanto leva para carregar um plugin? | 6,4 ms da área própria na flash, uma vez, ao ligar |
| C ou Rust? | Igual numa bridge (5,8 contra 6,1 µs por evento); o C é 38% mais rápido em trabalho pesado |
| Quanto a rede e o serviço somam numa fala? | Menos de 10 ms na mediana |
| O modo seguro pega um plugin travado? | Sim, em 3,7 s, em C e em Rust |

## Serviço: TypeScript com Bun contra Go

Mesmo comportamento nos dois (`prototypes/`): um WebSocket por gadget, Postgres 18, uma fala a cada ~10 s por gadget
(1 s de áudio Opus subindo, 200 ms fixos no lugar do reconhecimento de fala e do agente, 1 s de fala descendo em
fluxo) e um aviso para todos a cada 5 s, gravado no banco. O gerador de carga roda na mesma máquina.

| Cenário | Servidor | Falas | Falhas | Até a resposta p50 / p99 / máx (ms) | Aviso p99 (ms) | Memória pico | Processador |
|---|---|---|---|---|---|---|---|
| 200 gadgets, 120 s | TypeScript | 2498 | 0 | 202 / 205 / 249 | 10 | 47 MB | 1,5% |
| 200 gadgets, 120 s | Go | 2500 | 0 | 203 / 252 / 400 | 15 | 33 MB | 3,1% |
| 1000 gadgets, 90 s | TypeScript | 9482 | 0 | 202 / 206 / 288 | 33 | 50 MB | 4,6% |
| 1000 gadgets, 90 s | Go | 9507 | 0 | 203 / 207 / 364 | 70 | 70 MB | 9,9% |

Os 200 ms são a espera simulada; o que passa disso é o custo do servidor. Processador em % de um núcleo. Uma primeira
rodada de 1000 gadgets em TypeScript teve p99 de 502 ms enquanto compilações do ESP-IDF rodavam na mesma máquina; a
tabela mostra a repetição sem compilação.

### 10 mil gadgets

Com o Postgres como vem (cada commit espera o disco), 10 mil gadgets fizeram as respostas chegarem a 5 s no p95 nos
dois servidores, com o servidor TypeScript usando só 30% de um núcleo. Dividir o gerador em 8 processos não mudou
nada. O gargalo era o Postgres gravando cerca de 1000 falas por segundo no disco, cada uma no seu commit. Com
`synchronous_commit=off` (o commit não espera o disco; uma queda de energia pode perder o último instante):

| Servidor | Falas | Falhas | Até a resposta p50 / p99 / máx (ms) | Aviso p99 (ms) | Memória pico | Processador |
|---|---|---|---|---|---|---|
| TypeScript (Bun puro) | 154 989 | 0 | 200 / 299 / 340 | 310 | 82 MB | 32% de um núcleo |
| TypeScript com Hono | 154 968 | 0 | 200 / 307 / 512 | 323 | 123 MB | 42% de um núcleo |
| Go | 155 028 | 0 | 200 / 201 / 232 | 239 | 475 MB | 93% (vários núcleos) |

- O TypeScript aguenta 10 mil gadgets numa máquina só. O Go tem a cauda mais curta, mas gasta 6 vezes a memória e 3
  vezes o processador.
- No serviço de verdade, a resposta não deve esperar a fala ser gravada: grava depois, em lote. Os avisos já são
  gravados em lote.
- O Hono custa uns 30% a mais de processador e 40 MB, com a mesma latência. Vale pela organização das rotas, do login
  e da validação no painel e na API.

## Código de plugin: no firmware contra ELF na PSRAM

`bench/`: o mesmo código compilado no firmware (rodando da flash pelo cache) e carregado como ELF na PSRAM pelo
`espressif/elf_loader`. As somas de conferência bateram em todas as rodadas. Compilado em `-O2`.

| Medida | No firmware | ELF na PSRAM |
|---|---|---|
| Quadro 240x240 (trabalho de memória), sem tráfego | 6,82 ms | 6,82 ms |
| Quadro 240x240, com tráfego de PSRAM no outro núcleo | 12,14 ms | 12,14 ms |
| CRC por tabela (trabalho de processador), sem tráfego | 1,33 ms | 1,33 ms |
| CRC por tabela, com tráfego | 1,35 ms | 1,40 ms |
| Tempo de carga | n/a | 3,9 ms |
| RAM interna gasta | n/a | 0 |
| PSRAM gasta | n/a | 2,0 KB (o tamanho do plugin) |

- Rodar da PSRAM custa o mesmo que rodar da flash enquanto o código cabe no cache. A única diferença medida foram
  poucos por cento num trabalho de processador com tabela, sob tráfego pesado de PSRAM.
- O código de plugin nunca toca na RAM interna, o recurso apertado do gadget.

### Nível de otimização do compilador

A mesma bancada em `-Og` (o padrão do ESP-IDF, usado pelo firmware do Charm até a 0.27.1) contra `-O2`:

| Medida | `-Og` | `-O2` |
|---|---|---|
| Quadro 240x240, sem tráfego | 10,52 ms | 6,82 ms (−35%) |
| Quadro 240x240, com tráfego | 15,07 ms | 12,14 ms |
| CRC por tabela, sem tráfego | 2,50 ms | 1,33 ms (−47%) |

No firmware completo do Charm 0.27.1 (Waveshare, três boots de cada):

| | `-Og` | `-O2` |
|---|---|---|
| Binário | 1.980.480 bytes | 1.969.280 bytes |
| RAM interna livre em uso | 159 KB (mínimo 105) | 164 KB (mínimo 110) |
| Quadro da tela principal | 8 ms | 7 a 9 ms |
| Ligar até conectar | 8,0 a 8,8 s | 8,2 a 10,2 s (depende do Wi-Fi) |

A tela principal parada é leve, então o ganho de velocidade não aparece nela; o ganho que aparece é de memória e
tamanho. O `-O2` pediu um ajuste (um espaço de 4 bytes para uma chave, que o compilador não conseguia provar que
cabia). O Charm sai em `-O2` desde a 0.27.2, e o core do Pockon também vai sair.

## C contra Rust

O mesmo trabalho portado para Rust (`bench/rust/`), sem a biblioteca padrão, carregado como ELF na PSRAM. As somas de
conferência bateram com as do C.

| Medida | C `-O2` | Rust `opt-level=3` |
|---|---|---|
| Quadro 240x240, sem tráfego | 6,82 ms | 9,38 ms (+38%) |
| Quadro 240x240, com tráfego | 12,14 ms | 14,44 ms |
| CRC por tabela, sem tráfego | 1,33 ms | 1,83 ms (+38%) |
| Tamanho do plugin | 2,0 KB | 5,9 KB |
| Tempo de carga | 3,9 ms | 4,1 ms |
| RAM interna gasta | 0 | 0 |

- O Rust roda, mas o trabalho pesado fica uns 38% mais lento no Xtensa do ESP32-S3: o LLVM da Espressif otimiza menos
  que o GCC para esse chip. Com `opt-level=2` deu o mesmo tempo.
- Montar um plugin em Rust pede dois ajustes, documentados em `bench/rust/`: o LLVM não gera as tabelas de literais
  que o ligador do Xtensa exige, então o assembly passa pelo assembler da Espressif; e as tabelas de salto ficam
  desligadas, porque iriam para uma área só de leitura.
- O modo seguro pega um plugin em Rust igual pega um em C.
- Numa bridge a diferença é uma fração de microssegundo por evento (próxima seção), então as duas linguagens servem.

## Core e bridge no gadget de verdade, pela rede

`bench/network/`: o core (Wi-Fi, WebSocket, leitura do JSON) mais um plugin de client carregado como ELF, falando
com o serviço em TypeScript na workstation pelo Wi-Fi de casa. Cada fala sobe 25 quadros de voz (1 s), o serviço
espera 200 ms (no lugar do reconhecimento de fala e do agente) e devolve 25 quadros. 30 falas por rodada.

| Rodada | Falas ok | Até a resposta p50 / p90 / máx (ms) | Até o fim da voz p50 / máx (ms) | Plugin por evento |
|---|---|---|---|---|
| C, servidor sem carga | 30 de 30 | 209 / 216 / 249 | 1212 / 1251 | 3,5 µs |
| Rust, servidor sem carga | 30 de 30 | 207 / 219 / 243 | 1210 / 1246 | 4,1 µs |
| C, servidor com mais 1000 gadgets | 30 de 30 | 210 / 215 / 222 | 1212 / 1221 | 3,3 µs |
| C, servidor com mais 10 mil gadgets | 30 de 30 | 206 / 222 / 232 | 1217 / 1319 | 3,6 µs |

- A rede e o serviço somam menos de 10 ms na mediana. Numa conversa de verdade, o tempo vem do reconhecimento de
  fala, do agente e da voz.
- Um servidor com 10 mil outros gadgets não muda o que o gadget sente.
- Entrar no Wi-Fi leva 1,3 s; do `hello` ao `ready`, 104 a 117 ms. A RAM interna livre cai de 323 KB para 272 KB com
  o Wi-Fi e o WebSocket abertos, com mínimo de 263 KB, igual em C e em Rust.

## Plugin separado do firmware

Um firmware só (`bench/network/`), e o plugin do client gravado à parte na própria área da flash (um cabeçalho com
marca, versão da API do core, tamanho, CRC e nome, seguido do ELF). Trocar de client é gravar só o plugin.

| Caso | Resultado |
|---|---|
| Área vazia | o core não roda nada e diz que não há plugin instalado e como instalar |
| Plugin em C (1.376 bytes) | conferir 0,24 ms, carregar 6,4 ms; 30/30 falas, resposta p50/p90/máx 207/213/244 ms, 5,8 µs por evento |
| Plugin em Rust (1.528 bytes), mesmo firmware | conferir 0,25 ms, carregar 6,4 ms; 30/30 falas, 208/222/415 ms, 6,1 µs por evento |
| Plugin com um byte trocado | o core recusa e diz que está corrompido e precisa ser gravado de novo |

- Carregar da área própria leva 6,4 ms, contra 3,9 ms com o plugin dentro do firmware: o carregador lê o ELF pela
  flash mapeada, que é mais lenta que o código do firmware já em cache. Acontece uma vez, ao ligar.
- A RAM interna fica igual à do plugin dentro do firmware: o plugin continua só na PSRAM.

## Um plugin que se mexe, na placa redonda

O plugin do agentes.chat com quatro agentes, na placa redonda do dono pelo USB, com o `perf` do console
([Debug](debug.pt-BR.md)). O tempo do laço principal conta também as esperas, então não é só a carga do processador.

| | 0.3.8, plugin 0.3.0 | 0.3.9, plugin 0.3.1 |
|---|---|---|
| Passar de um agente para outro | 12 a 15 imagens por segundo, 38 a 41 ms cada | 25 por segundo, 35 ms cada |
| Um agente parado, nos primeiros 5 segundos | 16 imagens por segundo, laço trabalhando 81 a 98% | 12, 62% |
| Parado depois disso | igual | 8, 46% |
| RAM interna livre, conectado | 97.479 bytes | 97.299 bytes |

- Pintar um agente leva 21 ms ali: 4 para limpar a imagem, 9 para a lateral, 5 para o corpo, 3 para os olhos e o que ele veste. Agora
  uma imagem só é pintada quando muda.
- Cada consulta ao chip de toque leva 3,4 ms, quase tudo a pausa que o driver dele faz. O fio do próprio chip avisou de todos os 84 toques do
  dono, sem nunca calar por mais de 9 ms depois de avisar do dedo; então, com a tela acesa, o chip é lido quando o fio avisa, e dez vezes por
  segundo de qualquer jeito.
- O gadget não tem sensor de corrente: quanto isso poupa de bateria não foi medido.

## Modo seguro

Um plugin feito para nunca voltar: o watchdog do core pegou a trava em 3,7 s, o gadget reiniciou sozinho e, no boot
seguinte, subiu sem o plugin, com o motivo pronto para a tela. A marca de "estava dentro do plugin" fica numa memória
que sobrevive ao reinício.

## O que ainda falta medir

- Uma bridge dentro do core completo, com tela, áudio e ligação rodando ao mesmo tempo.
- A área de plugins como sistema de arquivos, com assets lidos em pedaços.
- Tocar H.264 no gadget.
- O custo de ler o JSON de controle no gadget, isolado.
