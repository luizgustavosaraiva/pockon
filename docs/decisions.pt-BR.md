# Decisões

[English](decisions.md) · **Português**

O que foi decidido, quando e por quê. Decisões novas substituem as antigas sobre o mesmo assunto; as antigas ficam
riscadas no histórico, no fim, para o raciocínio não se perder.

## Decisões em vigor

| # | Assunto | Decisão | Data |
|---|---|---|---|
| 1 | Nome | Pockon. "Pockit" colidia com um computador de bolso e com uma fintech. pockon.com e pockon.io não tinham registro no whois; nada foi comprado. | 20/12/2026 |
| 2 | Público | Quem usa o gadget com a plataforma que já tem. Plataformas são bem-vindas, mas não são o foco. | 19/12/2026 |
| 3 | Como conseguir o gadget | Comprar a placa pronta (Waveshare, Spotpear) e instalar sozinho pelo site, pelo USB. | 19/12/2026 |
| 4 | Peças e nomes | Core, Board, Client (a plataforma externa), Plugin (um pacote), Bridge, Extension, Capability, Assets, Translations, Service. Veja [Conceitos](concepts.pt-BR.md). | 20/12/2026 |
| 5 | Builds | Um core por placa e um plugin por client, separados. Nunca um build por placa × client. | 20/12/2026 |
| 6 | Pacote do plugin | Um arquivo por client, como um mod de jogo: manifest, bridge, extensions, assets, translations, assinatura. O core coloca cada parte no lugar. Um plugin também pode ser só de extensions. | 20/12/2026 |
| 7 | Como o código do plugin roda | ELF nativo carregado na PSRAM pelo carregador de ELF da Espressif, a partir de um pacote separado do firmware. Testado no gadget: 6,4 ms para carregar, sem RAM interna. | 20/12/2026 |
| 8 | Estender o core | Extensions acrescentam capabilities com nome sem mexer no core. Pull request no core só para hardware, tempo crítico, interrupções ou flash; decidimos juntos se pertence ao core. | 20/12/2026 |
| 9 | Tamanho do plugin | Sem limite fixo: o limite é a flash livre da placa. Lentidão causada por um plugin é escolha de quem o fez. | 20/12/2026 |
| 10 | Linguagem dos plugins | C ou Rust, à escolha do autor. Plugins oficiais em C. O custo por evento é 5,8 µs em C e 6,1 µs em Rust. | 20/12/2026 |
| 11 | O que um plugin pode mudar | Tudo, respeitando o core: o modo seguro e a atualização não podem ser substituídos. | 19/12/2026 |
| 12 | Vários clients | Vários instalados, um ativo; dois ao mesmo tempo só se o hardware aguentar. | 19/12/2026 |
| 13 | Capabilities comuns | Gravação com ata, lembretes, timers, foco, lugares e resumo da manhã ficam no core. A bridge pode substituir as telas delas. | 19/12/2026 |
| 14 | Idiomas do gadget | O core escolhe o idioma, começando com inglês e português. Arquivos de tradução por idioma; plugins e clients têm de seguir o idioma do core. Veja [Idiomas](languages.pt-BR.md). | 20/12/2026 |
| 15 | Idioma do código | Código 100% em inglês: nomes, comentários, nomes de arquivo, registros. | 20/12/2026 |
| 16 | Documentação | Escrita em inglês, com a versão em português ao lado de cada arquivo (`README.md` e `README.pt-BR.md`). | 20/12/2026 |
| 17 | Linguagem do serviço | TypeScript com Bun, com o framework Hono para organizar rotas, login e validação. O Bun puro aguentou 10 mil gadgets simulados sem falhas, com 82 MB e 32% de um núcleo; o Hono soma uns 30% de processador e 40 MB, com o mesmo tempo de resposta. | 20/12/2026 |
| 18 | Banco | Só Postgres. | 19/12/2026 |
| 19 | Onde o serviço roda | Self-host primeiro; um servidor gerenciado nosso depois. | 19/12/2026 |
| 20 | Como chegar ao serviço | HTTPS com qualquer domínio grátis; redes de casa (impressão digital do certificado) e túneis de terceiros são permitidos. | 19/12/2026 |
| 21 | Protocolo | O de hoje, com versão; dados pesados em quadros binários. | 19/12/2026 |
| 23 | Quais clients | Só plataformas abertas. agentes.chat primeiro, depois a API e o MCP genéricos, depois tucano.sh, depois OpenBot se a licença permitir. | 19/12/2026 |
| 24 | Client do agentes.chat | Funciona com o agentes.chat oficial como ele é; o que faltar vira um pull request pequeno. | 19/12/2026 |
| 25 | Escolha do client | No site de instalação junto com o core, ou depois no gadget pelo Wi-Fi. O pacote vem do nosso repositório ou da plataforma, um servindo de reserva para o outro. | 19/12/2026 |
| 26 | Voz no servidor gerenciado | Chaves de voz da própria pessoa; o servidor é grátis. | 19/12/2026 |
| 27 | Tempo de resposta | A nossa parte (rede local, serviço, plugin) soma menos de 10 ms. O que vem de APIs externas (fala, agente, voz) não é controle nosso. | 20/12/2026 |
| 28 | Transição | O lab do Agentes Charm só recebe correções; os pull requests abertos continuam abertos; os Charms de hoje passam para o Pockon pelo USB quando ele estiver pronto. | 19/12/2026 |
| 29 | Área de plugins | Um sistema de arquivos na flash fora dos dois espaços do core: uma pasta por plugin, sem tamanho fixo por plugin, a versão anterior guardada até a nova ser confirmada. A medir no gadget antes de virar definitivo. | 20/12/2026 |
| 30 | Licença | Apache-2.0: qualquer pessoa pode usar, mudar e distribuir o Pockon, inclusive em produtos, com concessão explícita de patentes. A mesma licença do ESP-IDF. O objetivo é um gadget de referência que qualquer sistema possa integrar. | 20/12/2026 |
| 31 | Repositório | `luizgustavosaraiva/pockon` no GitHub, a conta pessoal do mantenedor. | 20/12/2026 |
| 32 | Regras de contribuição | O desempenho de hoje é o piso (medidas de antes e depois), o CI tem de passar, o core só muda quando uma extension não resolve, testes junto com cada mudança, código em inglês com documentação nos dois idiomas, Conventional Commits com assinatura DCO. Veja [CONTRIBUTING.pt-BR.md](../CONTRIBUTING.pt-BR.md). | 20/12/2026 |
| 33 | Placas | Uma pasta por fabricante e modelo em `boards/`, com pinagem, links do esquema, especificações e um `board.json` legível por máquina. | 20/12/2026 |
| 34 | Serviço e painel | Um container a partir de `service/`: o Hono no Bun serve a API e o painel. O painel é React com Vite, Tailwind CSS e shadcn/ui, com o tema do design system (cores, títulos em Pockon Pixel, cantos de pixel). Login com better-auth; banco com Drizzle ORM no Postgres. A landing page é um site estático separado (`site/`), depois. O mesmo modelo do Keyhall, com Bun e Postgres. | 21/12/2026 |
| 35 | Quem entra | E-mail e senha. A primeira conta é a do dono; depois dela, sem novos cadastros. Convidar outras pessoas depois. | 21/12/2026 |
| 36 | Endereços | `pockon.cubo.company` na VPS3 (Dokploy) por enquanto; depois `app.pockon.io` para o app e `pockon.io` para a landing page. | 21/12/2026 |
| 37 | Versões | A versão mais recente de cada ferramenta e biblioteca (Bun, Hono, Vite, Tailwind, shadcn, React…), mantidas em dia. | 21/12/2026 |
| 38 | Atualizações do firmware | O serviço não guarda firmware: uma tag gera uma Release no GitHub (um arquivo por placa e um manifesto com SHA-256), o serviço lê a mais nova a cada 10 minutos e avisa os gadgets, que baixam do GitHub. Nada instala sozinho: pelo gadget ou pelo painel. A versão nova roda em teste e volta sozinha se não ligar. Veja [Atualizações](updates.pt-BR.md). | 2026-12-21 |
| 39 | Economia de energia | As regras do Charm no core, aplicadas por cada placa: a tela escurece e apaga depois de 30 s (um ajuste), o primeiro toque ou botão só acende, o chip cochila na bateria com a tela apagada sem deixar de ser alcançado pelo serviço, e o que chegar acende a tela. Desligar sozinho começa em nunca. Veja [Economia de energia](power.pt-BR.md). | 2026-12-21 |
| 40 | Builds debug e release | Um build feito num computador é debug: o console USB controla o gadget (prints, abrir, tocar, arrastar, os botões, o nome da tela). As releases são compiladas com `POCKON_BUILD=release` e deixam o console de fora (6,9 KB de RAM e 5 KB de código de volta na Waveshare). Sem chave no gadget: um release só vira debug gravando um build pelo cabo, então só um cabo nunca controla o gadget de alguém ([debug](debug.pt-BR.md)). |
| 41 | Cada tela na sua resolução, preto é apagado | O core desenha a tela de cada placa na resolução dela e posiciona as partes pelo tamanho, formato e densidade da tela, como um site responsivo (240 × 240, uma redonda de 466 × 466, uma larga e baixa): nenhuma placa mostra a imagem de outra ampliada. Fundos são preto puro: no AMOLED esse pixel fica apagado e não gasta nada, no LCD é o cinza escuro da luz de fundo. As regras: [Responsivo](design-system.pt-BR.md#responsivo). | 2026-12-21 |
| 42 | Gestos das bordas e acesso rápido | Como num celular, em todas as placas: da borda de baixo para cima vai aos apps, da borda de cima para baixo abre o acesso rápido (Wi-Fi, som, economia, brilho, volume, ajustes). Nenhum gesto fecha uma aprovação ou um timer tocando. Som desligado mantém o timer, o pomodoro e encontrar o gadget. Veja [Telas](design-system.pt-BR.md#telas). | 2026-12-21 |
| 43 | As telas se movem em profundidade | A tela que sai diminui e escurece para o fundo enquanto a outra segue o dedo, em todas as placas: mostra de onde se veio, e preto sobre preto dispensa uma linha. A tela é desenhada no segundo núcleo, longe do Wi-Fi e do TLS, cujas conexões a congelavam por 1,4 s. | 2026-12-21 |
| 44 | MCP com uma chave por agente | Claude Code, Gemini CLI e outros se ligam em `/mcp` com uma chave do painel, que diz se pode pedir aprovações e tem limite de envio. As permissões do próprio Claude Code chegam ao gadget pelo hook HTTP dele, sem instalar nada. Só um toque aprova; o que não cabe inteiro no gadget se decide no computador. Veja [MCP](mcp.pt-BR.md). | 2026-12-21 |
| 45 | Bloqueio, apps sem fim e só botões | A tela acende num bloqueio, então o bolso não aperta nada. Os apps da tela redonda continuam para todos os lados, como num relógio. Uma placa com PLUS, BOOT e PWR funciona sem toque, então depois pode vir uma sem tela de toque; um botão só faz o que está destacado. Veja o [design system](design-system.pt-BR.md). | 2026-12-21 |
| 46 | Agentes entram pelo navegador | O agente abre o navegador e a pessoa toca em "Permitir": nenhuma chave é copiada. O plugin de MCP do Better Auth faz o protocolo (OAuth). A permissão é lida a cada pedido, então desconectar vale na hora. As chaves ficam para o que não tem navegador. Veja [MCP](mcp.pt-BR.md). | 2026-12-21 |
| 47 | Inglês e português no gadget | Escolhido em **Ajustes › Idioma** e no primeiro início, antes de tudo; muda na hora. Os textos são tabelas constantes na flash, feitas de `gadget/translations/`, e o CI falha se faltar um. O serviço sabe o idioma de cada gadget e diz aos agentes para escrever nele. Veja [Idiomas](languages.pt-BR.md). | 2026-12-21 |
| 48 | Rede Wi-Fi digitada é salva sem teste | Uma rede digitada na página de configuração fica salva mesmo fora de alcance: o hotspot do próprio celular está desligado enquanto ele configura o gadget. A escolhida na lista ainda precisa conectar. Veja [Página de configuração](setup-page.pt-BR.md). | 2026-12-21 |
| 49 | Cada agente alcança os gadgets escolhidos para ele | Um, alguns ou todos, escolhidos na tela "Permitir" ou ao criar uma chave, e trocados quando quiser no painel. O serviço garante. "Todos" inclui os gadgets adicionados depois. Workspaces com várias pessoas são ideia para [mais adiante](roadmap.pt-BR.md). Veja [MCP](mcp.pt-BR.md). | 2026-12-21 |
| 50 | A pessoa escolhe como os apps aparecem | **Ajustes › Apps**: infinito (a colmeia), grade (duas colunas que rolam para baixo) ou lista. Nenhum estilo tem páginas para contar, então cabe qualquer quantidade de apps. Infinito é o padrão na tela redonda e grade na quadrada. Um plugin é um app só, e o que ele traz fica dentro. Veja [Telas](design-system.pt-BR.md#telas). | 2026-12-21 |
| 51 | A pessoa pode escolher o Wi-Fi em uso | Uma rede salva tem **Conectar**: o gadget vai para ela agora, mesmo saindo de outra que funciona, e passa a tentá-la primeiro. Serve para trocar uma rede pública pelo próprio hotspot. Se não der certo, a tela diz o motivo e o gadget segue para as outras salvas, para não ficar sem rede. Veja [Página de configuração](setup-page.pt-BR.md). | 2026-12-21 |
| 52 | Segurar para falar, no nosso serviço | A voz vai para o serviço do Pockon, não para o de um client. Ele ouve, responde e fala com as chaves do dono: Gemini, OpenAI, ElevenLabs ou um servidor próprio, cada parte com o escolhido. A resposta vem escrita e falada no mesmo pedido. Veja [Voz](voice.pt-BR.md). | 2026-12-21 |
| 53 | A voz é Opus a 24 kHz e 24 kbit/s | Comparado com AAC, MP3, Speex e ADPCM: nada chegou perto nos mesmos 2,5 KB por segundo. A perda do Charm vinha dos 16 kHz, não do codec. Em ponto fixo no gadget. Veja [Voz](voice.pt-BR.md#o-codec). | 2026-12-21 |
| 54 | Como os plugins são carregados | O pacote de um plugin fica numa área só dele da flash e é lido ali; só o código vai para a memória externa, pelo ELF loader da Espressif, quando o gadget liga. Sem sistema de arquivos, sem índice, sem RAM interna. Veja [Plugins](plugins.pt-BR.md). | 2026-12-22 |
| 55 | Um plugin só enxerga o que o core empresta | Um cabeçalho e uma lista curta de funções C; a ferramenta recusa o resto. O código roda numa tarefa só dele: um que trava ou quebra é desligado, e a tela diz isso. A assinatura ainda não é conferida, então por enquanto só por USB. Veja [Plugins](plugins.pt-BR.md#quando-dá-errado). | 2026-12-22 |
| 57 | O gadget só pergunta sobre as conversas dele | Uma aprovação só abre no gadget quando a conversa começou nele, e só quando cabe inteira na tela. O gadget é um lugar para conversar, não um espelho. | 2026-12-22 |
| 58 | Um plugin fala com o serviço pelo core | O `ask` empresta a conexão da voz: nenhuma tarefa nem RAM interna a mais, e o plugin nunca vê um token. Veja [API do core](core-api.pt-BR.md#falar-com-o-serviço). | 2026-12-22 |
| 59 | Um firmware, um serviço, nenhuma plataforma dentro | Tudo de uma plataforma (código, telas, visual, login, como as mensagens dela são traduzidas) fica no pacote do plugin dela. O firmware, o serviço e o painel só têm o que é geral. O que vários plugins precisam pode entrar no core, como função para todos. Substitui a 22 e a 56. Veja [O modelo de plugins](plugin-model.pt-BR.md). | 2026-12-22 |
| 60 | Permissões como no Android | O manifesto lista o que o plugin quer usar, e a pessoa aceita ao instalar. O core não empresta, e o serviço não entrega, o que não foi aceito. Veja [Permissões](plugin-model.pt-BR.md#permissões). | 2026-12-22 |
| 61 | Um ícone, e uma interface inteira | Um plugin tem o ícone dele entre os apps. Abrir entra na interface dele, que toma o gadget inteiro. Os Ajustes podem fazer dele a tela de Início. | 2026-12-22 |
| 62 | O serviço passa as mensagens adiante | Ele sabe qual plugin cada gadget tem e entrega no formato que esse plugin declarou: direto da plataforma, ou por um mapa que vem no pacote. Nunca roda código de um pacote. | 2026-12-22 |
| 63 | Instalar pelo painel | Um arquivo ou um da biblioteca de pacotes conhecidos, por Wi-Fi. Uma plataforma pode ter um botão próprio que leva até lá. | 2026-12-22 |
| 64 | A memória à vista | Ajustes › Memória mostra o que está em uso e o livre, e quanto cada plugin ocupa. O que não cabe é recusado, dizendo quanto falta. | 2026-12-22 |
| 65 | agentes.chat: um pull request pequeno | Ele manda os eventos da conversa para fora e recebe as decisões de volta, depois de uma tela de permissões, no lugar dos cinco pull requests do Charm. O plugin faz o que o Charm faz. Deixa a 24 mais precisa. | 2026-12-22 |
| 66 | Permissões por área e ação | Como na AWS ou na Cloudflare: `motion:read`, `home:replace`, `settings:add`. Uma lista só, lida pelo core e pela ferramenta. Quem pergunta é o próprio gadget, antes da primeira vez e de novo quando uma versão nova quer mais. Deixa a 60 mais precisa. Veja [Permissões](plugin-package.pt-BR.md#permissões). | 22/12/2026 |
| 67 | A memória livre é o único limite | Sem número fixo de plugins: um só pode tomar a área toda. O espaço é conferido ao instalar, e a recusa diz quanto falta. | 22/12/2026 |
| 68 | Pacotes assinados | ECDSA P-256, conferida no gadget com a chave pública do projeto. Um sem assinatura só roda depois de um alerta vermelho, então os plugins da própria pessoa não precisam de chave. Veja [Assinatura](plugin-package.pt-BR.md#assinatura). | 22/12/2026 |
| 69 | Um plugin só fica na memória enquanto é usado | O pacote fica na flash, e os textos, imagens e sons são lidos lá. O código vai para a RAM externa quando o plugin abre e sai quando fecha; ficam o usado como Início e os que têm `background:run`. | 22/12/2026 |
| 70 | Aceitar pelo painel | Num plugin assinado pelo projeto, o sim do painel vale também no gadget. Um sem assinatura é perguntado no gadget também, para que entrar numa conta não baste para rodar código nele. Veja [Instalar](plugins.pt-BR.md#instalar-pelo-painel). | 22/12/2026 |
| 71 | O menu do painel | Um menu lateral que recolhe: Dispositivos, Plugins (a loja), Agentes, IA (decisão 79); e, para desenvolvedores, MCP, API (chaves e documentação) e Registros. Minha conta no pé. Cada tela tem um endereço. | 22/12/2026 |
| 72 | Registros de chamadas | Toda chamada com uma chave ou o login de um agente é registrada: quem, o quê, como foi, quanto demorou. Nunca o que foi escrito nela. 30 dias, no máximo 5.000. | 22/12/2026 |
| 73 | Conectar uma plataforma | Pelo painel: **Conectar**, a plataforma abre, a pessoa permite. A tela de permissão faz parte do módulo da plataforma. Sistemas simples usam a API. | 22/12/2026 |
| 74 | A loja vem do GitHub | Um plugin que entra em `plugins/` é compilado, assinado e publicado pelo GitHub, e todo painel o encontra em até 10 minutos, com atualizações. Quem cria um plugin não assina nada. | 22/12/2026 |
| 75 | Um plugin que ninguém revisou | Aparece com quem fez e "Não revisado pelo Pockon", sem vermelho. As permissões sempre aparecem, e o gadget continua perguntando. Sem lista de chaves de autores confiáveis. Muda o visual da #68. | 22/12/2026 |
| 76 | Instalar por um link | Basta o endereço de um repositório do GitHub cuja release tem um `.pockon`; as versões novas aparecem como atualização, nunca se instalam sozinhas. | 22/12/2026 |
| 77 | Bolso não é dedo | Com a tela apagada só um toque curto acende, quando o dedo sai; o que encosta ou desliza não faz nada. Um dedo parado deixa de contar como uso depois de 10 s. O gadget guarda o que fez em cada 5% da bateria. Veja [Economia de energia](power.pt-BR.md#para-onde-vai-a-bateria). | 22/12/2026 |
| 78 | Como o painel troca de tela | [React Router](https://reactrouter.com) para os endereços e [TanStack Query](https://tanstack.com/query) para os dados, que ficam acima das telas: lidos uma vez quando a pessoa entra, mostrados na hora em toda visita, atualizados por trás. Uma tela nunca abre vazia. Nada de roteador caseiro nem busca dentro de efeito. | 23/12/2026 |
| 79 | Dois tipos de conta de IA | O **Voz** do painel vira **IA**. Uma conta de **modelo** pensa (Anthropic, OpenAI, Gemini, DeepSeek, OpenCode, OpenCode Go, Command Code e outros); uma conta de **voz** ouve e fala (ElevenLabs, Gemini, OpenAI). Cada uma tem a sua chave, nunca dividida entre as duas. As chaves já guardadas ficam: a que respondia vira também conta de modelo. Veja [Voz](voice.pt-BR.md#ligar). | 23/12/2026 |
| 80 | Como uma plataforma se conecta ao plugin dela | Só padrões abertos: OAuth 2.1 (descoberta, um cliente que se registra sozinho, PKCE) para a permissão da pessoa, e [Standard Webhooks](https://www.standardwebhooks.com) para os eventos assinados. O pacote só diz onde a plataforma está; o serviço passa os bytes adiante. Um evento por vez, pego antes do próximo. Veja [Conectar uma plataforma](connecting-a-platform.pt-BR.md). | 23/12/2026 |
| 81 | O Pockon tem o próprio cérebro | Um agente por conta, o mesmo em todos os gadgets dela, com uma conversa e uma memória divididas entre eles. Ele mora no serviço do Pockon e pensa com a conta de modelo do dono. O agentes.chat vira um plugin opcional, depois dele. As ideias estudadas lá são escritas de novo: o código AGPL deles não é copiado. Veja [O cérebro](brain.pt-BR.md). | 23/12/2026 |
| 82 | O que o cérebro decide sozinho | O interno e o que dá para desfazer (lembrete, timer, volume): ele faz e avisa. O que sai para fora ou não tem volta (enviar, pagar, apagar) pede o sim da pessoa num cartão. Um modelo de decisão nunca dá permissão. Veja [O cérebro](brain.pt-BR.md#o-que-foi-decidido-e-por-quê). | 23/12/2026 11:09 |
| 83 | Pedido que demora | Ele avisa na hora e trabalha por trás; o gadget fica livre. O trabalho aparece com opção de cancelar, e o resultado chega num cartão no gadget em que foi pedido (desligado: nos outros da conta). | 23/12/2026 11:09 |
| 84 | Iniciativa | Proativo sempre. O limite segura só o som: depois de 3 avisos por iniciativa dele no dia, ou das 22h às 8h, o cartão chega em silêncio. O que a pessoa pediu não entra no limite. Resumo do dia desligado de início. Tudo se ajusta no painel. | 23/12/2026 11:11 |
| 85 | Conta de decisão | Um terceiro tipo de conta de IA, opcional, com vários provedores (OpenCode Go, TypeSafe, OpenRouter, Cloudflare, Gemini, OpenAI ou servidor próprio). Sem ela, um modelo pequeno do dono responde os julgamentos comuns, e os que dependem de probabilidade de verdade viram uma regra do código. Completa a #79. | 23/12/2026 11:12 |
| 86 | Saber se ele aprende | Evals por comando, com chaves de verdade, antes de mudar o cérebro; no CI, com respostas fixas. No painel, um placar feito do que já foi registrado, sem chamar modelo. | 23/12/2026 11:14 |
| 87 | O que se repete vira aprendizado ou habilidade | Preferência repetida vira proposta para as instruções; método que funcionou, com 3 pontos de uso em 2 dias ou conversas, vira habilidade. O que veio de fora ou deu errado, nunca. A pessoa vê, edita, trava e desfaz. | 23/12/2026 11:14 |
| 88 | O que ele alcança fora | Busca e leitura de páginas públicas desde o início, com um quarto tipo de conta, a de **busca**. Agenda, e-mail e outros serviços vêm na etapa seguinte, por MCP e com cartão de aprovação. | 23/12/2026 11:16 |
| 89 | O que o cérebro pede ao gadget | As ordens vão com o estado do gadget, não com a conversa, e o gadget conta como foi antes de o modelo dizer que fez. Cada uma tem um número e é feita uma vez. O gadget diz o que sabe fazer; a um firmware antigo nada é pedido. | 23/12/2026 |
| 90 | Trabalhos na tela | Um trabalho aparece só no gadget em que foi pedido, com um botão para parar. O resultado chega num cartão que o gadget pode ler inteiro em voz alta: o cartão aponta para o trabalho, então apagar um apaga o que o outro lê. | 23/12/2026 |
| 91 | Um cartão silencioso | Ele não toca nem acende a tela, e espera ser visto. O que pede uma escolha sempre toca. | 23/12/2026 |
| 92 | O que um serviço pode fazer sozinho | O que o próprio serviço diz que só lê é livre; todo o resto pede um sim num cartão, também quando ele não diz. A pessoa muda a regra de cada ação, e a que o serviço mudou volta a pedir. | 23/12/2026 |
| 93 | Um sim vale para um pedido exato | O cartão mostra o que vai ser enviado e só isso é enviado, uma vez. Depois de um reinício no meio, ele diz que não sabe, em vez de tentar de novo. A resposta é dada no gadget ou no painel, e vale a primeira. | 23/12/2026 |
| 94 | Um endereço que ninguém deu pergunta antes | Depois de ler algo de fora, uma ação livre que leva um endereço que a pessoa nunca citou pergunta. Uma página ou um e-mail não consegue fazer ele mandar dados para algum lugar. | 23/12/2026 |
| 95 | Procurar serviços pelo nome | A busca usa o registro público de MCP e mostra quem publicou cada um. O selo é só do site que tem o nome procurado, porque qualquer um publica com qualquer nome. | 23/12/2026 |
| 96 | Esforço de cada modelo | O dono escolhe quanto cada modelo pensa, entre os níveis que ele tem. Os níveis nunca ficam escritos no código: vêm da lista do provedor ou, quando ela não diz, do catálogo aberto models.dev. | 23/12/2026 |
| 97 | OpenAI pela API Responses | Os modelos novos da OpenAI só usam ferramentas e esforço juntos nela. Os GPT do OpenCode e do Command Code vão pelo mesmo caminho. Nada fica guardado lá. | 23/12/2026 |
| 98 | A Groq ouve, e quem ouve é escolhido numa lista | O dono tem uma chave lá. Ela só ouve: as vozes dela não falam português. Na conversa, as palavras do Pockon ficam em amarelo e as da pessoa continuam no quadro cinza. | 23/12/2026 |
| 99 | Um plugin pode desenhar os próprios pixels: `image` e `pixels`, API 0.6 | A arte dele ficava limitada a quadrados coloridos e texto. A função é geral e o core não sabe o que é desenhado. Os agentes do agentes.chat são um porte do desenho da própria plataforma, nunca redesenhados, e ficam no pacote dela, com a licença dela (AGPL-3.0). | 23/12/2026 |
| 100 | Um plugin ouve e fala por meio do core | Segurar a tela dele entrega ao plugin as palavras, nunca o som, e só o core abre o microfone. O serviço só transforma voz em palavras e palavras em voz: nenhum cérebro roda. Duas permissões, `talk:answer` e `voice:play`. | 23/12/2026 |
| 101 | A tela de um plugin pode abrir sozinha, quando a pessoa está livre | A resposta ou a pergunta de um agente não pode esperar ser achada. Ela nunca cobre um alarme, uma aprovação, uma conversa ou algo sendo configurado: aí vira aviso. Com `notices:show`. | 23/12/2026 |
| 102 | As dezesseis telas do plugin do agentes.chat estão aprovadas, desenhadas ao vivo no gadget | Aprovadas pelo dono como primeira versão visual, com as mesmas animações do filme. Quem desenha é o plugin, 25 vezes por segundo: não é vídeo. | 23/12/2026 |
| 103 | Tudo o que o Agentes Charm fazia, desacoplado e em módulo | Pedido do dono. O que é geral vai para o Pockon, o resto para o plugin, e o agentes.chat recebe só um módulo pequeno, para os pull requests poderem ser aceitos. É testado numa instância própria: o código oficial mais o módulo. [A lista](charm-parity.pt-BR.md). | 24/12/2026 |
| 104 | As configurações de um plugin ficam no painel, atrás de uma engrenagem | Pedido do dono: o agentes.chat pode ser qualquer servidor, e o plugin precisa saber qual. A página é a mesma para todo plugin e não conhece plataforma nenhuma; o que há para configurar vem do pacote. O gadget não precisa dela. | 24/12/2026 |

## Para depois

- **Vídeo** (`display.video`, H.264 como no gadget Muse): agora não. Quando alguém precisar, entra como pull request
  no core.

## Em aberto

- Comprar os domínios.

## Histórico

- 19/12/2026: ~~Nome: Pockit~~. Substituído por Pockon (#1) depois da busca de conflitos.
- 19/12/2026: ~~Linguagem do serviço decidida por teste de carga entre TypeScript e Go~~. O teste foi feito; o
  TypeScript foi escolhido (#17).
- 19/12/2026: ~~O código do plugin roda direto da flash, ligado num endereço fixo~~. O ELF na PSRAM mediu a mesma
  velocidade sem precisar de endereço fixo (#7).
- 19/12/2026: ~~Plugins oficiais em C, com um plugin de teste em Rust~~. O Rust foi medido e as duas linguagens são
  aceitas (#10).
- 22/12/2026: ~~Os clients ficam no nosso repositório, uma pasta por client (#22)~~. O pacote é separado e pode morar em
  qualquer lugar (#59).
- 22/12/2026: ~~O agentes.chat entra pelo servidor MCP dele, com o código no nosso serviço e nada mudado lá (#56)~~. Isso
  prendia o serviço a uma plataforma e não dava eventos ao vivo (#59, #65).
