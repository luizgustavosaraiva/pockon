# Onde estamos

[English](status.md) · **Português**

Leia primeiro ao voltar ao projeto, e atualize no mesmo commit do trabalho. Última atualização: 01/01/2027.

## Agora

- **Plugins em Lua, em teste ([Plugins em Lua](lua.pt-BR.md)):** o motor está no firmware do ramo `feat/lua-plugins`, em nenhuma versão publicada. Medido numa LCD-1.54 com quatro apps pequenos e dez scripts feitos para quebrá-lo; a AMOLED-1.75C, só no simulador. **Não testado:** a MUMA, um script com tradutor no serviço, a voz, a bateria. **A seguir, pedido do dono:** os plugins do Tucano e do agentes.chat copiados inteiros em Lua, para conhecer os limites.
- **Temas ([estudo](themes.pt-BR.md)):** viável em camadas, primeiro um pacote de cores, letras, ícones e sons, depois peças em Lua. Nada decidido nem construído.
- **Os painéis em que o gadget já esteve ligado ficam salvos nele (decisão 163, [Página de configuração](setup-page.pt-BR.md#o-endereço-do-painel)):** **Ajustes › Painel** mostra até 5, como o Wi-Fi faz com as redes. Voltar a um não pede código; um novo abre o QR Code ou, na placa redonda, é digitado nela. Os QR Codes são preto puro no branco, e o Assistente pede só o que falta. No firmware 0.3.29. Testado no simulador com o serviço de verdade, nas três placas; uma LCD-1.54 achou sozinha o painel em que já estava. O dono trocou uma LCD-1.54 entre dois painéis à mão. Ela mostrava o painel que estava deixando como ligado até a troca acontecer; a partir do firmware 0.3.30 ela diz que está conectando desde o toque, e não espera mais o pedido que estava em andamento. Essa parte só foi testada no simulador. **Falta testar:** a placa redonda.
- **O seu próprio servidor transcreve, sem chave (decisão 162, [Voz](voice.pt-BR.md#ligar)):** um serviço novo só precisa de um modelo. A TinyASR vem na imagem; o Parakeet é baixado com um toque; transcrição e voz ficam separadas em **IA**, e a voz é opcional. As contas que já existiam continuam ouvindo e falando. Testado com as suítes e na imagem de verdade, num computador: os dois modelos transcreveram, e o Parakeet foi baixado de verdade. Em arm64, os dois programas só rodaram emulados. O dono falou com ela por uma LCD-1.54, com o serviço num servidor de 6 núcleos: entendeu bem, e rápido. O firmware 0.3.29 pede só o que falta.
- **O primeiro início de um serviço na internet:** sem erros no log. As tabelas são criadas antes de a biblioteca de login as ler, e um endereço que não pode ser um arquivo do painel não é mais procurado no disco (robôs testam ataques para outros programas minutos depois de um endereço novo ganhar o certificado). O código da primeira conta tem 16 caracteres no lugar de 8, e com https o navegador é avisado para não usar outra coisa. Testado iniciando o serviço num banco vazio, antes e depois, e com endereços estranhos.
- **Licença nova (decisão 161, [Licenças](../LICENSING.pt-BR.md)):** a AGPL-3.0 para o firmware, o serviço e o painel, a Apache-2.0 para o kit de plugins, e um [CLA](../CLA.pt-BR.md) que um workflow pede no pull request. A verificação só foi testada com pull requests inventados. O registro é a [#125](https://github.com/luizgustavosaraiva/pockon/issues/125). Desde 02/12/2026 o GitHub bloqueia o `pull_request_target` em repositórios públicos: uma política do Actions deste libera só para o `cla.yml` (**Settings › Actions › Policies**). **Falta:** um primeiro aceite de verdade e, depois, tornar `CLA` uma verificação obrigatória. Nenhum advogado leu os textos.
- **Os textos do painel em francês (issue #108):** todos os textos do catálogo dele. Tamanhos de arquivo, aspas e perguntas com um nome agora vêm dos catálogos, e as porcentagens, do `Intl`, para cada idioma espaçar do seu jeito. Os textos em inglês e português continuam iguais; a escolha de idioma mostra o francês como terceira opção, e quebra a linha num celular estreito. Basta o idioma do navegador para ele abrir em francês. Testado com a suíte do painel e olhando as páginas montadas em francês, largas e na largura de um celular, com dados inventados. **Falta testar:** com um serviço de verdade.
- **O serviço fala francês (issue #108, [Idiomas](languages.pt-BR.md#pedidos-ao-serviço)):** os 210 textos, as frases escritas no código, datas e horas. As letras que vieram com o francês só chegam a um gadget que mostra francês; os outros recebem as simples. O que um plugin manda para a própria tela vai como veio. Um texto longo termina entre duas letras, pelos bytes que o gadget guarda. Inglês e português continuam iguais, menos os sinais que sumiam e agora chegam em letras simples (œ e æ, espaços e hifens que não quebram, «», €, −, ² e ³), os nomes, que também perdem aquelas sete letras (`Noël` → `Noel`), os nomes dos planos do Claude e do ChatGPT, agora no idioma da mensagem, e os comandos do Claude Code com mais de 511 bytes, agora decididos no computador. Só no serviço, testado com a suíte. **Falta testar:** uma placa, uma IA de verdade e o computador do agente em francês.
- **Os textos do gadget em francês (issue #108):** os textos, as letras que faltavam nas fontes e a página de configuração. Inglês e português continuam iguais; a tela Idioma mostra o francês sozinha, na terceira linha. Testado desenhando todas as telas em francês nos dois formatos, e compilando o firmware da `waveshare-154` e da `waveshare-amoled-175c`: 48 KB a mais de flash na segunda, a mesma RAM interna. No firmware 0.3.29, e visto numa LCD-1.54. **Falta testar:** na placa redonda.
- **Corrigido em 31/12/2026: montar o serviço desistia quando um download caía.** O serviço no ar perdeu duas publicações (#112 e #114) porque o servidor perdeu a conexão ao baixar os programas dos planos de IA. Agora o `service/get.sh` continua de onde parou e ainda confere a assinatura de cada arquivo. Testado com um servidor que derruba a conexão seis vezes, e montando a imagem.
- **A Soniox ouve e fala, com emoção (decisão 160, [Voz](voice.pt-BR.md#ligar)):** uma conta de voz em **IA**, que começa com a voz Daniel. Os sinais para a voz nunca chegam à tela nem ao que fica guardado. Só no serviço. Testado com a suíte e com a Soniox de verdade num computador, ouvindo, falando e apagando; um modelo de verdade usou bem os sinais em seis perguntas. **Ainda não foi ouvida numa placa.**
- **A voz da próxima frase é feita adiantada (decisão 164, [Voz](voice.pt-BR.md#como-funciona)):** numa rede que para de vez em quando, o gadget tem mais voz guardada. Só no serviço, então nenhum gadget precisa de versão nova. Testado com a suíte e com a Soniox de verdade num computador; as redes ruins foram calculadas. **Ainda não foi ouvida numa placa em 3G ou 4G.**
- **Ouvir de novo não pede nada ao provedor (decisão 165, [Voz](voice.pt-BR.md#ouvir-de-novo)):** a voz de cada frase fica guardada por 7 dias. Só no serviço, então nenhum gadget precisa de versão nova. Testado com a suíte, nas três placas simuladas e com a Soniox de verdade num computador. **Ainda não foi ouvido numa placa.**
- **O servidor pode incluir a voz e o resto (decisão 166, [Voz](voice.pt-BR.md#incluído-para-todos)):** a página IA mostra **Já incluído**, com todas as vozes do provedor para procurar, ouvir e escolher, e quanto da voz do mês já foi usado. Outro provedor é outra configuração, sem mudar a tela. Testado com a suíte, em que o provedor muda da Soniox para o Gemini e volta, com provedores simulados, e com a Soniox de verdade num computador: as 200 vozes, e uma delas ouvida. **Falta testar:** uma conversa numa placa com o que vem incluído, e um segundo provedor de verdade.
- **Pronto para idiomas da comunidade (decisão 159):** as ferramentas aceitam um idioma incompleto e usam o inglês no resto, e o serviço não escreve mais em português para um gadget num terceiro idioma. Testado com um arquivo parcial em francês. O francês em si vem da comunidade (issue #108). A tela Idioma é uma lista como as outras, com um globo no lugar do título na primeira vez que liga (aprovada em 31/12/2026): conferida nos testes de tela com dois, três e cinco idiomas, e com dois na LCD-1.54. O globo da primeira vez não foi visto numa placa. O painel também aceita idiomas incompletos.
- **Issue segue formulário, e o GitHub confere (decisão 158):** formulários novos para idioma e para melhoria, o de erro pede a placa e a versão, e uma Action responde o que está certo e o que falta (`tools/issue_check.py`). A conferência tem testes; a Action ainda não respondeu uma issue de verdade.
- **Mais fácil de rodar em casa (decisão 157, [Auto-hospedagem](self-hosting.pt-BR.md)):** os comandos só do Docker Compose, também no PowerShell; o instalador oferece instalar o Docker no Linux, diz como resolver um Docker parado ou fechado para o usuário, aceita outra porta e, dentro do WSL, dá o endereço do Windows, onde antes dava um que nenhum gadget alcançava. Rodado do zero no Linux em 30/12/2026, dos dois jeitos, com as imagens publicadas: conta, login, cópia de tudo, tudo apagado e trazido de volta. **Falta testar:** um Windows de verdade, um Mac de verdade, arm64 e o instalador pondo o Docker numa máquina limpa.
- **Site em inglês.** As páginas em inglês têm imagens, captura do painel, prévia de compartilhamento e manifesto próprios. Conferidos o build estático e a imagem local. Sem publicação ou teste de prévia nas redes.
- **Idiomas do painel (decisão 156).** Troca na entrada, no menu do usuário ou em Minha conta. Conferido no Chromium local em larguras de computador e celular com uma conta descartável. Sem teste em celular físico.
- **Idiomas do serviço (decisão 156).** A API respeita o idioma do pedido ou do gadget e guarda a preferência do painel. Testado com PostgreSQL 18, inclusive pedidos simultâneos nos dois idiomas. Sem teste em placas físicas ou contas reais de provedores.
- **Um arquivo para colar no Dokploy, Coolify ou Portainer (decisão 154, [Auto-hospedagem](self-hosting.pt-BR.md)):** ele só pede o endereço. Rodado do zero com Docker num computador, com imagens feitas deste código: a conta criada com o código do registro, tudo recriado e mantido, e os comandos do agente não conseguem ler a chave. No Dokploy, com domínio e HTTPS, ele subiu sozinho em 29/12/2026 e mostrou um defeito: na rede que o Dokploy divide entre os aplicativos, o serviço achou o computador do agente de outro Pockon, que recusou a chave dele. Agora os nomes internos terminam no do projeto; a mesma cópia foi atualizada com isso e funcionou, com a conta mantida e o computador dela, e depois foi apagada. **Não testado:** Coolify, Portainer e arm64.
- **Serviços prontos para conectar (decisão 153, [Serviços](brain.pt-BR.md#serviços)):** 18 serviços com um botão, uma janela que diz o que pedir depois, e uma busca que continua na lista pública. O serviço do Pockon chegou ao login dos 18 em 29/12/2026; Airtable, Atlassian e outros mostraram então a verificação contra robôs, e só a página do Linear foi aberta num navegador de verdade. **Não testado:** permitir até o fim em algum deles, e uma ação de verdade.
- **Webhooks (decisão 152, [Webhooks](webhooks.pt-BR.md)):** um endereço para cada sistema, que manda o que já manda hoje; a pessoa escolhe no painel os campos do aviso, e pode pedir para avisar só com um valor. Só no serviço. Testado com os testes do serviço e num Chromium de verdade com o serviço de verdade, com envios feitos à mão. Em 29/12/2026 o dono testou e funcionou. **Não testado:** Safari e Firefox.
- **Perguntas dos agentes, respondidas no gadget (decisão 151, firmware 0.3.26, [Avisos](notices.pt-BR.md#uma-pergunta-com-as-respostas)):** uma lista de até 8 respostas, para escolher uma ou várias, ou a resposta falada. Para qualquer agente por MCP ou pela API, e para as perguntas do próprio Claude Code pelo hook dele. O que é decidido no computador sai do gadget. Testado no simulador das três placas, com um substituto da voz; e com o Claude Code 2.1.358 de verdade perguntando no gadget simulado (um toque, a voz, e uma resposta no computador, que tirou o cartão), com um substituto do modelo dele. Em 29/12/2026 o dono respondeu duas na placa redonda, no toque. **Não testado:** responder por voz numa placa, e o Codex, o Antigravity e o OpenCode perguntando por ali.
- **Conectar o Orca e o T3 Code pelo painel, corrigido em 29/12/2026 (decisão 155, Orca 0.1.2, T3 Code 0.1.3):** o dono não conseguiu conectar nenhum dos dois. O relay do Orca fica hoje num endereço que o pacote não citava, e o T3 Code pode dar só um código, sem link. Agora o painel aceita os dois, diz o motivo quando não conecta e só pede o endereço quando falta. O tradutor do T3 Code passou nos 11 testes na 0.1.18 e na nightly 0.1.17 que o dono usa; o do Orca chega ao relay de verdade, que recusou um convite falso como deveria. **Não testado:** um pareamento até o fim pelo Orca Relay e pelo T3 Connect, que pede a conta do dono.
- **O Assistente mostra que está trabalhando (decisão 150, firmware 0.3.25, [No gadget](brain.pt-BR.md#no-gadget)):** cada passo e o serviço dele, a resposta na mesma tela, as dez últimas conversas a um arrasto, a tela acesa enquanto algo continua, e nenhuma pergunta para uma chamada que só lê. Testado com substitutos da IA e dos serviços, e no simulador das três placas. Nas placas do dono, as dez últimas conversas ficaram lentas demais para usar; a 0.3.27 corrige como elas são desenhadas ([Memória](memory.pt-BR.md#as-regras)), medido no computador: 285 mil letras consultadas por quadro viraram 3 mil. **Não testado:** essa correção numa placa, uma IA de verdade escrevendo os passos, e um modelo de decisão de verdade avaliando chamadas como as da Cloudflare. Os quatro plugins dizem quando alguém trabalha neles (Tucano 0.3.2, agentes.chat 0.6.2, Orca 0.1.1, T3 Code 0.1.2) e precisam do firmware 0.3.25; testados no núcleo do firmware nas duas telas.
- **Um arquivo pronto também vai para um e-mail ou drive que está dentro de outro serviço (29/12/2026, [Um arquivo chega à pessoa](computer.pt-BR.md)):** com o executor.sh ou o Keyhall conectado, o cartão pode mostrar Gmail ou Drive pelo nome. Só no serviço. Testado com substitutos para a IA, o modelo de decisão e o serviço, no computador de verdade do agente. **Não testado:** o executor.sh e o Keyhall de verdade, e se uma IA de verdade acha o que há dentro deles.
- **De duas a três vezes mais memória rápida livre (decisão 149, firmware 0.3.24, [Memória](memory.pt-BR.md)):** 220 KiB na placa quadrada (eram 70) e 188 na redonda (98), na mesma velocidade, com regras e duas verificações para o que vier depois. Medido nas duas placas com contas de verdade. Na quadrada: uma conversa, uma gravação, a configuração do Wi-Fi abrindo, uma atualização inteira pela internet e uma versão nova que se confirma sozinha. **Não testado:** instalar um plugin e cochilar na bateria com ela, e a Spotpear, que só teve a compilação e o simulador.
- **Corrigido no serviço em 29/12/2026:** uma única recusa de uma plataforma conectada por chave, como o Tucano, acabava com a conexão de vez, e a pessoa tinha de remover e conectar de novo, como o dono fez nesse dia. Agora ela só acaba quando é recusada por mais de um minuto, pelo menos três vezes e sem nenhuma resposta boa no meio, e o log conta. Testado com um substituto; o motivo da recusa do Tucano não é conhecido.
- **O plugin do T3 Code (0.1.1, decisões 145 e 148, `plugins/t3code`):** os projetos e o que cada thread está fazendo; aprovar ou recusar um comando depois de ler ele todo; responder no toque ou por voz; ler o plano e mandar fazer; falar com uma thread, parar, tentar de novo e começar outra. O tradutor passou em 11 testes num T3 Code 0.1.18 de verdade, com um substituto no lugar do modelo de IA. As telas rodam no núcleo do firmware, nas duas formas e nos dois idiomas, com 128 KB no máximo. **Não testado:** o endereço do T3 Connect, que pede uma conta; uma IA de verdade; e nenhuma placa.
- **Um arquivo pronto chega à pessoa (decisão 147, [Um arquivo chega à pessoa](computer.pt-BR.md#um-arquivo-chega-à-pessoa), firmware 0.3.23):** o cartão lista os serviços que ela conectou e o painel; o endereço só abre com o login dela. Testado com os contêineres de verdade, um serviço feito para o teste e um substituto da IA, e no simulador das três placas. **Não testado:** um serviço de verdade, como Google Drive ou Gmail, uma IA de verdade, e nenhuma placa.
- **O plugin do Orca (0.1.0, decisão 143, `plugins/orca`):** quem trabalha, quem terminou e quem espera; permitir ou negar um comando depois de ler ele todo; responder no toque ou por voz; falar com um agente, parar e começar uma tarefa; e os bots, cada um com o mascote dele. O tradutor passou em 9 testes num Orca 1.4.326 de verdade com o Claude Code de verdade, só o modelo de IA era um substituto, e em 5 pelo relay, com o servidor do Orca e o relay de teste do próprio Orca. As telas rodam no núcleo do firmware, nas duas formas e nos dois idiomas, com 628 KB no máximo. **Não testado:** o Orca Relay de verdade, que pede uma conta; uma IA de verdade; e nenhuma placa.
- **Os tradutores sabem falar com uma plataforma que cifra de ponta a ponta (decisão 142, [Um pareamento](translators.pt-BR.md#um-pareamento)):** WebSockets, criptografia, uma conexão feita a partir de um código colado e os outros endereços que o pacote declara, no serviço. Testado com uma plataforma feita para o teste e contra a criptografia do próprio Node. É a base para o Orca e o T3 Code: o Orca já usa. Desde a decisão 144 um tradutor também sabe assinar, para um login que só se renova com uma chave; testado contra a verificação do próprio Node e, no plugin do T3 Code, contra um T3 Code 0.1.18 de verdade.
- **O agente tem um computador só dele (decisão 140, [O computador do agente](computer.pt-BR.md)):** arquivos no painel, comandos com um cartão antes, regras fixas, lixeira e versões de antes. Os contêineres de verdade foram atacados por dentro e usados pelo serviço, com um substituto da IA. **O dono experimentou com uma IA de verdade em um gadget de verdade em 28/12/2026:** funcionou, e perguntou demais. Agora ele vai até o fim sozinho e só pergunta o que é perigoso ou suspeito (decisão 141), testado com substitutos da IA e do modelo de decisão, ainda não com os de verdade; os cartões de comando, de apagar e de bloqueio estão no firmware 0.3.22, experimentados no simulador das três placas; faltam os do trabalho passo a passo.
- **O assistente leva as coisas até o fim e oferece o próximo passo (decisão 139, [O cérebro](brain.pt-BR.md#levar-as-coisas-até-o-fim)):** no serviço, nada para instalar no gadget. Testado com um substituto da IA. **Não experimentado com uma IA de verdade:** se ele oferece na hora certa é o que os 11 casos novos medem, e eles precisam de uma chave.
- **Uma terceira placa, a Spotpear ESP32-S3-AI-1.54-MUMA (firmware 0.3.21):** tem o arquivo de placa dela, com um codec só para o alto-falante e o microfone, toque num barramento próprio e só o BOOT como botão. Ligou numa placa de verdade, com 88 KB de RAM interna livre, e as telas foram comandadas pelo cabo. O dono usou em 28/12/2026: tela, toque, brilho, alto-falante, volume e microfone funcionam. **Ainda não testado:** bateria, desligar e atualizar por Wi-Fi. Só entra no pockon.com quando tiver a imagem dela.
- **O gadget é ligado como uma TV (decisão 138, firmware 0.3.20):** nenhum painel vem no firmware; o celular dá o Wi-Fi e o endereço, e um QR Code com seis números liga. A [página que ensina a criar um painel](https://pockon.com/painel) é para onde o gadget manda quem não tem. Testado no simulador das duas telas, com o serviço de verdade, inclusive que um gadget de antes continua no painel dele, e a página do celular em testes. O dono usou em 28/12/2026 e funcionou. **Não testado:** com a câmera de um celular de verdade, e a página do gadget salvando só o endereço (essa parte só foi compilada).
- **Corrigido no serviço em 28/12/2026:** sair da tela Painel e voltar deixava o gadget sem código por até 9 minutos. Agora ele ganha um novo cada vez que pede; vale também para os firmwares já instalados.
- **O Assistente pensa com um plano do Claude ou do ChatGPT (decisão 137, [Planos de IA](ai-plans.pt-BR.md)):** no serviço e no painel, nada para instalar no gadget. A ponte respondeu com o Claude Code e o Codex de verdade e contas de verdade, usando ferramentas, num computador. No contêiner, os dois programas deram um link e um código de entrada de verdade. A entrada inteira e o limite foram testados com substitutos. O dono entrou pelo painel em produção e funcionou (28/12/2026). **Ainda não testado:** um plano no limite de verdade, a imagem arm64 e uma conversa por voz num gadget.
- **O pockon.com diz onde comprar (28/12/2026):** cada placa tem um anúncio do AliExpress escolhido pelo dono, qual opção pegar nele, e o fabricante e o modelo para buscar. A quadrada é vendida ali com e sem toque, e só a com toque funciona. O anúncio da redonda não diz o fabricante: tamanho, resolução e caixa de alumínio batem. Nenhum foi comprado para conferir. Os planos do Claude e do ChatGPT aparecem como funcionando.
- **[pockon.com](https://pockon.com) está no ar (28/12/2026, decisão 136):** a apresentação, as placas e o instalador pelo navegador, em português e inglês, com o firmware 0.3.19 dentro. Visto num navegador de verdade, nas larguras de computador e de celular. **O instalador nunca gravou uma placa de verdade**, e a página dele diz isso. Depois de cada versão do firmware, rode `site/deploy.sh`.
- **pockon.com/links (28/12/2026):** onde comprar as placas em que o Pockon roda e mais nove aparelhos, a partir de `site/links.ts`. Os links são do dono no AliExpress e pagam comissão, e a página diz isso. As placas da página inicial usam os mesmos links.
- **Uma resposta do Tucano sai só no gadget que perguntou (Tucano 0.3.1, decisão 135):** dois gadgets, cada um com a sua conexão com a mesma conta, respondiam os dois. Testado com um Tucano 0.9.1 de verdade, um substituto no lugar da IA e dois gadgets feitos pelo teste. Não nas placas. A correção está no tradutor: não há nada a instalar no gadget.
- **O que um agente do Tucano está fazendo aparece no gadget (Tucano 0.3.1):** a tela sabia mostrar desde a primeira versão, mas nada mandava, então ela só dizia "Pensando…". Agora cada passo chega nas palavras do próprio Tucano, no máximo um a cada segundo e meio. Testado com um Tucano 0.9.1 de verdade e um substituto no lugar da IA. Não nas placas. Não há nada a instalar no gadget.
- **As rotinas, listas e notas do assistente, e o "Meu dia" no gadget (decisão 132, [O cérebro](brain.pt-BR.md#rotinas-listas-e-notas)):** no serviço e no firmware 0.3.19. Testado no computador e de ponta a ponta no simulador das duas telas, com substitutos no lugar da IA. Não numa placa, nem com uma IA de verdade. O painel cria e muda uma rotina com dias e horários, e tem as listas e as notas.
- **Um Wi-Fi sem internet diz isso (decisão 133), e um toque é contado na hora (decisão 134):** no firmware 0.3.19. Testado no simulador das duas telas; o jeito de a placa descobrir que não há internet só foi compilado.
- **O assistente busca na internet sem chave (decisão 131).** Testado com a Parallel e a Firecrawl de verdade; a Exa, só no limite. Ainda não testado a partir do servidor, nem por voz num gadget.
- **Corrigido no serviço em 28/12/2026:** um plugin atualizado no gadget podia falar com o tradutor da versão anterior por até 6 horas, o que o dono viu como o menu do Tucano 0.3.0 falhando. O tradutor agora acompanha a loja a cada olhada, de 10 em 10 minutos.
- **O menu do Tucano no gadget (Tucano 0.3.0, decisão 130):** o que espera a pessoa, conversas e canais para ler e falar, rotinas para ligar, desligar ou rodar já, e o dia, onde o que falhou continua. O tradutor foi testado com um Tucano 0.9.1 de verdade e um substituto no lugar da IA, e as telas no simulador das duas telas. Não numa placa. As listas mostram até 24 linhas. Uma lista não abre mais rolada depois de uma tela que foi até o fim; essa correção está no firmware 0.3.18.
- **Conectar o Tucano só com o link (decisão 130):** o painel pede o link que o app copia, ou abre o endereço do Pro a partir do nome, e a página do plugin diz como, passo a passo. Visto num navegador de verdade, com dados de mentira.
- **Toda resposta é ouvida (firmware 0.3.17, Tucano 0.2.6, agentes.chat 0.6.1, decisão 129):** a tela que apagava deixava o plugin debaixo do bloqueio, e o que chegava ali tinha a voz e o som recusados. Agora ele volta aceso. Uma resposta que espera a voz de outra é falada depois dela, e uma cuja voz não vem toca o aviso. API de plugins 0.12. Primeiro repetido, depois certo, no simulador das duas telas. Ainda não numa placa.
- **Na frente do computador, quieto (Tucano 0.2.6):** o que a pessoa lê no app até dois minutos depois de escrever lá não a chama no gadget; uma pergunta ou aprovação que siga aberta depois disso chama. Com a página deixada aberta e ninguém ali, uma resposta que chega nesses dois minutos não é avisada.

- **Publicado:** firmware 0.3.30, para as duas placas da Waveshare e a Spotpear, com voz, plugins, o que uma plataforma manda a eles, e o cérebro no gadget. Cada gadget só
  atualiza quando o dono manda.
- **Uma fila só para os avisos, 27/12/2026** (decisão 125, [Avisos](notices.pt-BR.md)): com vários plugins chamando ao mesmo tempo, nenhum
  aviso se perde mais. API de plugins 0.11. O Tucano 0.2.0 e o agentes.chat 0.6.0 usam a fila, e pedem o firmware 0.3.16. Testado no
  computador, no simulador das duas telas e na placa quadrada, com os dois plugins chamando juntos; na redonda, um depois do outro. O que é decidido
  num gadget agora sai dos outros da pessoa. Não testado: o mesmo instante na redonda, e uma pergunta respondida num de dois gadgets de verdade (uma aprovação foi).
- **Tucano 0.2.3 (27/12/2026):** o que um agente responde, pergunta ou propõe vai só para o gadget onde a pessoa falou, e não para todos os dela. Medido na quadrada de verdade, em produção, desde soltar a tela: ouvido em 0,7 a 1,3 s, enviado em 1,1 a 1,8 s, 10 a 15 s no Tucano e na IA dele (uma vez, mais de 20 s), e a voz 0,4 a 1,9 s depois. O Tucano liga um servidor do OpenCode a cada mensagem: 2 s disso aqui, sem IA nenhuma.
- **Da caixa até uma conversa (27/12/2026):** [um guia só](getting-started.pt-BR.md), o painel instalado com um comando, a imagem dele para amd64 e arm64, e uma imagem completa do firmware para placa nova nas versões a partir da 0.3.16. O instalador foi rodado num computador, em casa e de novo por cima; ainda não num servidor com domínio, nem uma placa nova gravada pelo navegador. O serviço não iniciava com um endereço de rede local; agora inicia.
- **O que o Tucano avisa a um celular (Tucano 0.2.5, decisão 128):** respostas, perguntas, aprovações, rotinas e outras novidades de conversas que nunca estiveram no gadget. Testado com um Tucano 0.9.1 de verdade e substitutos no lugar da IA e do gadget, e a tela no simulador. Não numa placa. O que o Tucano avisa com o serviço do Pockon fora do ar não é dito depois, a não ser o resultado de uma rotina.
- **A loja aceita qualquer versão (27/12/2026, decisão 127):** o Tucano 0.2.4 e o agentes.chat 0.6.0 entram nela como estão.
- **Uma conexão para cada gadget (Tucano 0.2.4, aprovada pelo dono em 27/12/2026):** cada gadget pode ter uma conta própria numa plataforma (decisão 126). Testado com um Tucano de verdade, com duas pessoas de um time e um gadget cada, falando com o mesmo agente ao mesmo tempo. Não testado em dois gadgets de verdade.
- **Erros em palavras atrás da Cloudflare (27/12/2026):** o serviço respondia 502 quando uma plataforma, uma IA ou um serviço não respondia, e a Cloudflare põe uma página dela no lugar de um 502 ou 504, então o painel mostrava só o número, visto com um código errado do Tucano. Agora ele responde 424, com o motivo. O Tucano 0.2.2 diz o caminho inteiro até o código: Configurações, Workspace, Pessoas.
- **No ar em 27/12/2026:** firmware 0.3.16, e Tucano 0.2.0 (desde o mesmo dia, 0.2.1) e agentes.chat 0.6.0 no repositório. As duas placas de verdade receberam a 0.3.16 publicada pelo
  ar (13 a 30 s de download) e ficaram nela, com 95,5 KB (quadrada) e 124 KB (redonda) de memória interna livre já no Wi-Fi.
- **A loja com cara de loja, 27/12/2026** (decisão 124): um destaque, os plugins pelo que servem, uma busca, uma página para cada um e o
  que a pessoa tem, como o dono aprovou. Cada plugin traz as próprias palavras e imagens dentro do pacote; o gadget recebe só a parte dele.
  Vista num navegador de verdade, na largura de computador e de celular, com quatro plugins e gadgets de mentira. O Dado 1.1.1 e o Nível
  1.0.1 trazem as deles; o Tucano e o agentes.chat estão com as deles prontas para quando entrarem na loja.
- **0.3.15 testada pelo dono na placa quadrada, 27/12/2026:** "funcionou muito bem".
- **Na 0.3.15:** API de plugins 0.10 (decisão 122): um plugin diz quais linhas mudaram, e só elas são desenhadas. É o que o plugin 0.5.0 do
  agentes.chat e o 0.1.0 do Tucano precisam; os dois estão nas releases do repositório, ainda não na loja. Na placa quadrada, com o mesmo
  código: 88 KB de memória interna livres depois de ligar, 78 KB com o Tucano aberto. A redonda só rodou uma versão anterior dele.
- **Corrigido no serviço em 26/12/2026:** o fim de uma gravação que chegava enquanto o último pedaço era olhado se perdia, e a ata
  começava até 10 segundos depois.
- **Na 0.3.14:** segurar a tela para falar enquanto a voz do agente ainda toca não deixa mais "Solte para enviar" preso.
- **Gravação com ata, na 0.3.13** ([Gravador](recorder.pt-BR.md), decisões 118 e 119): no core e na página **Gravações** do
  painel, aprovada pelo dono em 25/12/2026. Testada no computador, no simulador das duas telas e na placa quadrada com contas de verdade:
  nenhum som perdido, e um corte de energia sem perda do que já estava guardado ([medidas](recorder.pt-BR.md#o-que-foi-testado)). A placa mostrou três defeitos, corrigidos: ouvir a ata podia
  falhar logo depois de enviar uma gravação, uma sala vazia virava palavras inventadas, e após religar o gravador dizia por até meio minuto que o serviço era antigo.
  Não medido: a bateria e a placa redonda.
- **Corrigido, na 0.3.10:** a página de configurar o Wi-Fi era muito lenta e podia nunca listar as redes. Relato do dono, reproduzido e medido na placa
  redonda ([Página de configuração](setup-page.pt-BR.md#o-que-a-deixa-rápida), decisão 113): agora 0,02 s para a página. O dono testou com um celular de verdade na placa redonda: a página abre e funciona. Na quadrada ainda não foi testado.
- **Na 0.3.11:** adicionar uma rede Wi-Fi no próprio gadget redondo, com um teclado; desenhado antes e aprovado pelo dono em 25/12/2026
  ([Página de configuração](setup-page.pt-BR.md#no-próprio-gadget), decisão 114). O quadrado continua com o celular. O dono digitou uma senha de verdade na placa redonda e ela conectou.
  O ícone de "Procurar" foi redesenhado depois desse teste, na 0.3.12.
- **Uma voz para cada agente, na 0.3.12** (decisão 115): nas configurações do plugin no painel, para qualquer plugin em que mais de um
  fala. Precisa do firmware com a API 0.9 e do plugin do agentes.chat 0.3.3. Testado com substitutos das vozes; ainda não numa placa.
- **"Me chame pelo gadget", no módulo do agentes.chat:** a pessoa pede a um agente, com as palavras dela, e o que ele diz e pede na conversa direta
  também vai para os gadgets dela, até ela escrever para ele no app ou pedir para parar. Nada mudou no plugin nem no firmware. Testado de ponta a
  ponta no simulador redondo, com um modelo substituto; ainda não numa placa. O que ele pede em canais também vai, nunca o que é dito lá.
- **No plugin do agentes.chat 0.4.0** (decisões 116 e 117): a última conversa com cada agente, com um toque nele, e votos, eventos, missões,
  equipes e configurações decididos no gadget. Funciona com o firmware 0.3.12 e precisa do módulo novo no agentes.chat. Testado no
  computador nas duas telas; na redonda também de ponta a ponta com um agentes.chat de verdade e um modelo substituto (última conversa, evento, voto e
  configuração; missões e equipes só nos testes do módulo e do plugin). Ainda não numa placa.
- **A ordem do dono para o que falta do Charm, 25/12/2026:** "me chame pelo gadget", a última conversa com cada agente, votos, missões e
  eventos, e a gravação com ata, que é do core. A ligação sem segurar a tela fica para depois.
- **Na 0.3.7:** API de plugins 0.6 (#24): um plugin desenha as próprias imagens, recebe o que a pessoa fala, fala, e abre a
  tela dele quando algo acontece. O plugin do agentes.chat precisa dela. Na placa quadrada, com o plugin aberto e agentes
  inventados, cada imagem leva de 5 a 16 ms para ser feita. Ainda não numa placa redonda de verdade.
- **Na 0.3.9:** passar entre as páginas de um plugin move só o que está nelas, e na placa redonda com o dobro de imagens por segundo; um agente
  parado custa cerca de metade do trabalho ([Benchmarks](benchmarks.pt-BR.md#um-plugin-que-se-mexe-na-placa-redonda), decisões 110 e 111). Vem com
  o plugin do agentes.chat 0.3.1, que precisa da 0.3.9 (API 0.8). Medido na placa redonda do dono; na quadrada não. A bateria não foi medida.
- **Corrigido, no plugin do agentes.chat 0.3.1:** aberto antes de o Wi-Fi conectar, ele ficava só com o último agente. Agora ele pede a lista de novo. E "Lodi respondeu"
  não cobre mais o cartão e a fala do próprio Lodi.
- **Corrigido, no plugin do agentes.chat 0.3.2:** ao passar de um agente para outro a tela ficava preta por um instante e ele piscava. Visto pelo
  dono numa placa de verdade; o plugin jogava fora a imagem dele na chegada. Um teste agora procura preto em cada momento da troca. A correção ainda não passou por uma placa.
- **O painel diz onde um plugin já está** e só oferece o que falta fazer (decisão 112). Testado num navegador simulado.
- **O segundo teste do dono, 24/12/2026:** a 0.3.8 com o plugin 0.3.0, nas duas placas: tudo funcionou, até a saída do "Pensando", que também
  parou o agente no agentes.chat. O que estava errado: a troca lenta de agentes e a loja oferecendo o que já estava instalado.
- **Na 0.3.8:** API de plugins 0.7 (decisões 106 a 109): o ícone de um plugin é uma imagem, e ele traz os próprios sons. O plugin
  do agentes.chat 0.3.0 usa os dois, tem saída do "Pensando", acompanha sozinho o visual novo de um agente e não tem joinhas.
  Testado no computador, nos dois tamanhos de tela, também com um agentes.chat de verdade (só os modelos eram substitutos); ainda não numa placa.
- **O primeiro teste de verdade do dono, 24/12/2026:** nas duas placas, com a conta dele, voz e modelo de verdade, na instância
  de teste. Conversar, as vozes, as animações e aprovar um agente novo funcionaram. Os cartões não apareceram: o gadget tinha
  o plugin 0.1.0, que não tem cartões.
- **Configurações de um plugin:** uma engrenagem no painel abre a tela, com o servidor com que ele fala e a conta (decisão 104).
  Testado num navegador real com o plugin do agentes.chat e um servidor na internet, até a página de login dele. Não
  testado: o login até o fim.
- **Na 0.3.6:** uma pergunta longa não passa mais por cima do que está embaixo dela na tela da conversa: ela para
  na última linha com "…". Visto no simulador das duas placas, ainda não numa de verdade.
- **No `main` desde 22/12/2026:** a voz e os plugins carregados pelo firmware (#1, com o #2), a base de plugins (#4), o painel
  com menu (#5) e a loja com plugins por link (#6). O #3 foi fechado: punha o agentes.chat dentro do serviço.
- **A loja está no ar:** o GitHub compilou, assinou e publicou o Dado e o Nível no primeiro merge, e a produção lê os dois.
- **Trabalho atual:** [o cérebro](brain.pt-BR.md), o agente do próprio Pockon (decisões 81 a 95). O serviço e o **Cérebro** do painel estão no
  ar desde o #14, e a parte dele no gadget desde o #15: timer, volume, brilho e apps por voz, trabalhos na tela com um botão para parar,
  resultados lidos em voz alta, cartões silenciosos. Testado na placa quadrada de verdade, com um serviço em casa e substitutos dos modelos:
  o gadget confirmou cada ordem em 28 a 75 ms, e um "Parar" chegou ao serviço em 0,4 s. Em repouso ele guarda 78,7 KB livres (78,9 na 0.3.4).
  Não testado: uma chave de verdade, os casos para modelos de verdade, a placa redonda (só no simulador), e ordens por https da produção.
- **Serviços para o cérebro** ([Serviços](brain.pt-BR.md#serviços), a quarta e última etapa): o dono conecta um servidor MCP pelo nome ou pelo
  endereço, cada ação tem uma regra, e o que muda algo fora pede um sim no gadget ou no painel. Testado com um substituto, e num navegador
  real. Dois servidores públicos de verdade conectaram e listaram as ações. O cartão foi testado na placa quadrada
  de verdade, com um serviço em casa e substitutos: apareceu uns 2 s depois do pedido, o sim foi cumprido em 0,3 s, o não não enviou nada, e
  parar no painel tirou o cartão em 0,3 a 1,3 s. Não testado: um login de verdade até o fim, uma ação de verdade, o cartão na redonda de verdade.
- **Corrigido, no plugin do agentes.chat 0.2.0 e no firmware 0.3.8:** escolher na lista um agente que já tinha respondido cortava a
  voz dele na hora, e a tela ficava em "Respondendo".
- **Corrigido, na 0.3.8:** três avisos curtos em português passavam da borda na placa quadrada. Um teste agora mede todos.
- **Uma plataforma e o plugin dela conversam nos dois sentidos** ([Conectar uma plataforma](connecting-a-platform.pt-BR.md),
  decisão 80): a pessoa conecta no painel, o plugin pede, e a plataforma manda eventos que acordam o plugin. Na placa quadrada
  de verdade, com um serviço em casa e um substituto da plataforma, um evento chegou ao plugin e voltou em 106 a 183 ms, e o
  maior chegou inteiro. Em repouso o gadget guarda 78,9 KB livres, como na 0.3.3. Não testado: uma plataforma de verdade, a
  placa redonda (só no simulador), e por https da produção.
- **O cérebro do Assistente é escolha do dono:** o **IA** do painel guarda contas de modelo (14 provedores, com o OpenCode Go) separadas das
  contas de voz, cada uma com a sua chave ([Voz](voice.pt-BR.md#ligar), decisão 79). Testado com substitutos e num
  navegador real; nenhuma chave de verdade de nenhum provedor foi usada. Os textos do gadget dizem **IA**
  desde a 0.3.4.
- **Esforço por modelo:** ao lado de cada modelo do **IA** o dono escolhe quanto ele pensa, só entre os níveis que o modelo tem (decisão
  96). Conferido com as listas reais de 23/12/2026: OpenCode Go 27 de 33 modelos com níveis e 6 sem; Command Code 89 de 118, com 5 que
  ninguém informa; OpenRouter 274 de 477, com 5. O pedido de cada provedor foi testado com substitutos, não com chaves de verdade. A
  documentação do Command Code não cita o campo do esforço: ele vai no formato da OpenAI, que ela diz seguir.
- **OpenAI pela API Responses** (decisão 97): pela documentação dela, o `gpt-6-luna` recusava as ferramentas do cérebro no formato antigo.
- **Corrigido: as abas do Cérebro derrubavam a tela.** Nos navegadores Chromium novos a rolagem devolve uma promessa, e o painel a entregava ao React
  como limpeza. Conferido no Chromium 159: todas as abas abrem, no computador e no tamanho de celular. Uma regra nos checks recusa esse erro.
- **A Groq ouve** (decisão 98), e o modelo de quem ouve sai de uma lista. Testado com substitutos, não com uma chave de verdade.
- **O painel troca de tela na hora:** cada tela começava vazia e buscava tudo de novo a cada visita. Agora os dados ficam
  acima das telas (decisão 78). Conferido num navegador real: dez cliques, um quadro em cada, nenhuma busca nova.
- **Corrigido (#7, no ar):** o painel ficava todo cinza ao clicar no menu. Agora um teste passa pelo menu inteiro, uma
  tela que falha avisa no lugar dela, e as regras do próprio React rodam nos checks.
- **Também na 0.3.3:** na redonda a pergunta passava por cima do anel da voz, e qualquer contato segurava a tela acesa. O
  gadget redondo do dono foi de 55% a 5% em duas horas no bolso: o contato é a causa provável, não provada. Agora o gadget
  anota [para onde vai a bateria](power.pt-BR.md#para-onde-vai-a-bateria), então a próxima vez responde.

## A base de plugins

| Parte | Estado |
|---|---|
| agentes.chat fora do serviço e do painel | feito |
| Pacote no formato 2: autor, permissões, assinatura, sem número fixo | feito |
| O gadget pergunta antes de um plugin rodar, e garante o que foi permitido | feito |
| Na memória só enquanto está aberto | feito |
| Usar como Início, uma linha em Ajustes, avisos | feito; testado só no computador, nenhum plugin de verdade usa ainda |
| Ajustes › Memória | feito |
| Sensor de movimento, com o plugin Nível como prova | feito; o dono inclinou as duas e os eixos do sensor estavam errados, cada placa de um jeito. Corrigido, e conferido pelo dono nas duas |
| Instalar por Wi-Fi, pelo painel, com uma biblioteca | feito; testado na placa quadrada contra um serviço em casa: meio segundo para um pequeno, 17 s para 3 MB. Não testado na redonda, nem por https da produção |
| A loja: compilada e assinada pelo GitHub no merge, lida por todo painel, com **Atualizar** | feito e testado contra um substituto do GitHub; o workflow rodou e publicou os dois primeiros |
| Um plugin pelo link do GitHub de quem fez, com as atualizações | feito e testado contra um substituto do GitHub |
| Um plugin que ninguém revisou: um aviso simples, sem vermelho | feito, desenhado no design system; ainda não está nas placas |
| Mensagens entre uma plataforma e o plugin dela | feito com um substituto da plataforma, na placa quadrada; um mapa para traduzir vem quando uma plataforma precisar |
| Ouvir a pessoa e falar, para um plugin; a tela dele abrir sozinha; páginas e partes que rolam (API 0.6) | feito, testado no computador com um substituto da voz; não testado com voz de verdade |
| O plugin do agentes.chat, no gadget | feito: as dezesseis telas ao vivo, 25 imagens por segundo, testado nos dois tamanhos de tela no computador, também com um agentes.chat de verdade (0.1.35 com o módulo abaixo, num banco só dele; só os modelos eram substitutos): conectar, conversar, um agente proposto, uma aprovação, e perguntas respondidas por botão, pela lista e por voz (0.2.0, decisão 105). Na placa quadrada, com agentes inventados, cada imagem leva de 6 a 18 ms para ser feita e uns 14 para ser mostrada. O dono rodou a 0.1.0 nas duas placas, com voz e modelo de verdade |
| Trocar os sons do gadget inteiro, acesso rápido, bloqueio | planejado, quando um plugin precisar |

Memória interna na placa quadrada, com isso: 81,7 KB livres em repouso (o piso é 76,4). Enquanto um plugin de 3 MB baixa, ela
cai a 65,2 KB, pelos buffers da rede, e volta.

## Próximos passos, em ordem

1. **O plugin do agentes.chat 0.5.0, pelo MCP oficial da plataforma** (decisão 123): nas releases do repositório desde 26/12/2026. O [tradutor](translators.pt-BR.md) dele entra com
   OAuth e faz os agentes com o visual deles, a conversa, perguntas, cartões de escolha, votos, aprovações, eventos, parar, a última conversa, e o que é
   respondido no app nesse meio-tempo. Testado com um agentes.chat de verdade neste computador, sem mudança nele, por `plugins/agentes-chat/tests/translator.e2e.ts`
   e, com o simulador, `tests/live.ts`; só os modelos eram substitutos. Não testado: a placa redonda, uma IA de verdade, a nuvem do próprio agentes.chat, um dia inteiro de uso e uma conexão feita antes com um servidor que tem o módulo.
   Precisa do firmware 0.3.15 (API 0.10). Faltas conhecidas: o que o MCP não mostra é decidido no app, um chamado de um agente chega até 30 segundos
   depois, e a cor de destaque de um workspace não é informada (os agentes ficam no azul de sempre). A ideia do módulo foi recusada por enquanto
   na issue #3464 deles, e o [#3693](https://github.com/agentes-chat/agentes-chat/pull/3693) está aberto, sem revisão; nada depende dele.
2. **O plugin do agentes.chat nas placas:** uma conversa com voz e modelo de verdade, nas duas.
3. **[Tudo o que o Agentes Charm fazia](charm-parity.pt-BR.md)**, desacoplado e em módulo (decisão 103): a lista diz o que já
   existe e o que falta.
   Achado em 26/12/2026 pelo teste de ponta a ponta: com a IA dele fora do ar, um agente deixava o gadget em "Pensando…" da segunda
   pergunta em diante, e o motivo da espera nunca chegava. Corrigido no módulo e visto na tela simulada; não numa placa.
4. **Outras plataformas, cada uma um plugin próprio:** na ordem Tucano, Orca, T3 Code, OpenBot. As telas e os rostos vivos do
   plugin do Tucano estão escritos (`plugins/tucano`) e foram aprovados pelo dono em 26/12/2026. O [tradutor](translators.pt-BR.md)
   dele fala com um Tucano 0.9.1 de verdade pelo serviço: conexão, agentes, conversa, pergunta, aprovação, rotina e parar, por
   `plugins/tucano/tests/translator.e2e.ts`, com o motor de teste do Tucano no lugar de uma IA e um substituto no lugar do gadget. O mesmo
   teste cobre o que o Tuca propõe: um agente novo, uma equipe, uma mudança em um agente (cada um no seu cartão) e uma rotina que ele mesmo
   criou; um canal, pastas emprestadas e o que não cabe inteiro no gadget são decididos no Tucano. Nas duas placas uma mudança foi pedida por voz e
   aceita em 26/12/2026; os cartões de equipe e de agente novo só foram vistos na tela simulada. Não experimentado: uma IA de verdade. O caminho inteiro foi experimentado
   na placa quadrada em 26/12/2026 com aquele Tucano, pelo Wi-Fi: instalado pelo painel, agentes e rostos, uma conversa, uma pergunta com
   opções e uma por voz, uma aprovação, a resposta em voz alta, a pergunta antes de parar (um substituto ouviu e falou, no lugar de uma
   conta de voz). A placa redonda fez o mesmo em 26/12/2026 perto do roteador, e também parou
   um agente: uns 21 ms por imagem naquela hora. Nela o pacote tinha ido pelo cabo, e a hora da última conversa, que
   agora é a do gadget, só foi experimentada no teste do serviço. Desde o mesmo dia cada agente entra com o próprio rosto quando a pessoa desliza: os outros são feitos antes e
   guardados compactados. Experimentado na placa redonda em cada acabamento (liso 0,1 s, pelúcia 0,4 s, vidro 0,7 s para ficar pronto),
   e uma cor ou um acabamento trocado no Tucano chegou às duas placas em segundos. Uma forma própria fica lisa na pelúcia, como no
   Tucano; o vidro dela é feito no gadget, uma vez só: fica na memória externa (no máximo 320 KB, para todas) com o app fechado, e abrir de novo nela já a mostra em vidro. Depois de ligar, ele é feito sozinho, sem ninguém esperando; só quando o app abre nos primeiros segundos ela fica lisa, por uns 4 s. O contorno, uma linha de texto, é lembrado junto do último agente; nenhuma imagem vai para a flash. Experimentado na placa quadrada em 26/12/2026. Na redonda, em 27/12/2026, ele às vezes não vinha: passava uns 70 KB dos 2 MB que um plugin pode ter, e ninguém tentava de novo. Desde o Tucano 0.2.1 ele é feito antes sem a versão lisa que ninguém vê, as imagens de quem está longe saem por um instante, e ele tenta de novo quando faltou memória. Visto na redonda: pronto na chegada depois de uns segundos no agente ao lado; chegando nele logo depois de ligar, mais de 4 s liso, tempo que não foi medido com precisão. O que um agente pergunta aparece só nele, uma tarefa pode ser parada haja o que houver esperando, e uma pergunta pode ficar sem resposta: o x no cartão a fecha também no Tucano e no agentes.chat. Experimentado em 26/12/2026 na placa quadrada com aquele Tucano e com um agentes.chat de verdade (0.5.0, pelo MCP dele: conversar, parar, uma pergunta, o x e uma aprovação), os dois num computador ao lado. O dono aprovou o x. Não experimentado: muitos agentes, e uma forma própria que não seja a do último agente, com o gadget
   sem rede desde que foi ligado (fica o rosto simples). A janela do código no painel está escrita e aprovada. Falta: alcançar um Tucano que está só no computador da pessoa. As telas foram experimentadas no simulador e na placa
   redonda. Na placa redonda, antes de desenhar: 6 a 13 ms por quadro em repouso, 16 a 30 pensando, acima da meta de 20 ms na pelúcia e
   no vidro. Os picos de 148 ms quando chegava um rosto de vidro acabaram: a pior imagem levou 42 ms na placa redonda e 23 ms na
   quadrada, em 26/12/2026. Sem toque por cinco segundos, a tela de um agente ocupa o processador de 23% (pelúcia) a 53% (vidro) do
   tempo na placa redonda e de 22 a 28% na quadrada; a última conversa, 21% nas duas. Memória, no computador: no máximo 1,5 MB na redonda e
   0,5 MB na quadrada. Na placa quadrada, um quadro inteiro: 9 a 12 ms, também com um rosto de pelúcia que pensa. O gasto de bateria não foi medido. O T3 Code e o OpenBot foram só
   estudados. Veja o [roadmap](roadmap.pt-BR.md#11-outras-plataformas).

Depois disso: canal de desenvolvimento, imagens assinadas, limites da IA, Bluetooth, Alarme, avisos com voz.

Pedido do dono em 26/12/2026, para quando o plugin do Tucano funcionar de ponta a ponta: a loja com cara de loja de aplicativos, com
banner e descrição de cada plugin, separada do que está instalado.

## Esperando o dono

- As telas de plugins (21 a 21i), a Memória (23), o Trabalhando (24 a 24d) e os Plugins do painel: já construídas, para aprovar ou mudar.
- Guardar uma cópia da chave de assinatura num lugar seguro.
- Colocar uma conta de modelo em **IA** e conversar: o primeiro teste com uma chave de verdade. Uma
  conta de decisão deixa a memória mais segura.
- Conectar um serviço dele em **Cérebro › Serviços**: o primeiro login de verdade.
- Atualizar os dois gadgets para a 0.3.12 e depois o plugin do agentes.chat para a 0.4.0, e usar o redondo na bateria, para ler o registro dele.

## Ainda nunca testado

A troca de agentes da 0.3.9 na placa quadrada; quanto a 0.3.9 poupa de bateria; o agentes.chat de produção do dono.
