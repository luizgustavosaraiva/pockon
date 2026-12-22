# Onde estamos

[English](status.md) · **Português**

Leia primeiro ao voltar ao projeto, e atualize no mesmo commit do trabalho. Última atualização: 22/12/2026.

## Agora

- **Publicado:** firmware 0.3.2, para a placa quadrada e a redonda.
- **No `main` desde 22/12/2026:** o #1, com o #2: a voz, e os plugins carregados pelo firmware. O #3 foi fechado: punha o
  agentes.chat dentro do serviço.
- **Trabalho atual:** a base de plugins, num pull request novo só, seguindo o [modelo de plugins](plugin-model.pt-BR.md).
- **O painel com menu** (dispositivos, plugins, agentes, voz, MCP, API, registros, conta): feito, num pull request próprio por
  cima da base de plugins. Para o dono aprovar.

## A base de plugins

| Parte | Estado |
|---|---|
| agentes.chat fora do serviço e do painel | feito |
| Pacote no formato 2: autor, permissões, assinatura, sem número fixo | feito |
| O gadget pergunta antes de um plugin rodar, e garante o que foi permitido | feito |
| Na memória só enquanto está aberto | feito |
| Usar como Início, uma linha em Ajustes, avisos | feito; testado só no computador, nenhum plugin de verdade usa ainda |
| Ajustes › Memória | feito |
| Sensor de movimento, com o plugin Nível como prova | feito; o dono inclinou as duas e os eixos do sensor estavam errados, cada placa de um jeito. Corrigido, para testar de novo |
| Instalar por Wi-Fi, pelo painel, com uma biblioteca | feito; testado na placa quadrada contra um serviço em casa: meio segundo para um pequeno, 17 s para 3 MB. Não testado na redonda, nem por https da produção |
| A loja: compilada e assinada pelo GitHub no merge, lida por todo painel, com **Atualizar** | feito e testado contra um substituto do GitHub; a chave está nos segredos do repositório; o workflow nunca rodou |
| Um plugin pelo link do GitHub de quem fez, com as atualizações | feito e testado contra um substituto do GitHub |
| Um plugin que ninguém revisou: um aviso simples, sem vermelho | feito, desenhado no design system; ainda não está nas placas |
| Mensagens entre uma plataforma e o plugin dela | o evento e as permissões existem; falta a metade do serviço |
| Responder ao segurar para falar; trocar sons, acesso rápido, bloqueio | planejado, quando um plugin precisar |

Memória interna na placa quadrada, com isso: 81,7 KB livres em repouso (o piso é 76,4). Enquanto um plugin de 3 MB baixa, ela
cai a 65,2 KB, pelos buffers da rede, e volta.

## Próximos passos, em ordem

1. **O resto da base de plugins** (acima).
2. **O módulo de eventos do lado do agentes.chat**, testado primeiro no servidor de testes do dono.
3. **O plugin do agentes.chat:** a interface do Charm, até fazer o que o Charm faz.
4. **Funções gerais que o Charm tinha:** lembretes, ligação sem segurar, gravação com ata.
5. **O pull request para o agentes.chat**, depois que o dono testar no gadget.

Depois disso: canal de desenvolvimento, imagens assinadas, limites da IA, Bluetooth, Alarme, avisos com voz.

## Esperando o dono

- As telas de plugins (21 a 21i), a Memória (23) e os Plugins do painel: já construídas, para aprovar ou mudar.
- Inclinar de novo as duas placas, com os eixos corrigidos (pelo cabo, ou na 0.3.3): a bolha tem que ir para o lado mais alto.
- Guardar uma cópia da chave de assinatura num lugar seguro.
- Publicar o firmware 0.3.3.

## Ainda nunca testado

Chaves de voz reais (Gemini, OpenAI, ElevenLabs), uma conta real do agentes.chat, e uma conversa com um agente na placa
redonda.
