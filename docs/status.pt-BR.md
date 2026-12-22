# Onde estamos

[English](status.md) · **Português**

Leia primeiro ao voltar ao projeto, e atualize no mesmo commit do trabalho. Última atualização: 22/12/2026.

## Agora

- **Publicado:** firmware 0.3.2, para a placa quadrada e a redonda.
- **Esperando o merge**, nesta ordem: #3 no #2, #2 no #1, #1 no `main`. Trazem a voz, os plugins carregados pelo firmware e
  uma primeira ligação com o agentes.chat. A produção então roda as migrações 0009 e 0010.
- **Trabalho atual:** fazer o código seguir o [modelo de plugins](plugin-model.pt-BR.md), antes de escrever o plugin de
  verdade do agentes.chat.

## Onde o código ainda difere do modelo

| Hoje | O modelo |
|---|---|
| O serviço tem o agentes.chat dentro: `service/server/src/clients/`, duas tabelas, frases em `voice/words.ts` | Nada de uma plataforma no serviço |
| O painel tem um cartão do agentes.chat (`agentes-chat.tsx`) | Uma tela geral de Plugins |
| O `ask` só alcança plugins escritos no `devices.ts` | Um canal que qualquer plugin instalado usa |
| Um plugin é um app; não pode ser o Início nem responder ao segurar para falar | Permissões `home` e `assistant` |
| Sem permissões no manifesto | Declaradas, mostradas e garantidas |
| Instala só por USB | Pelo painel, por Wi-Fi, com uma biblioteca |
| Todo plugin ligado fica na memória desde o início, no máximo 8 | Carregado quando abre |
| Sem tela de memória | Ajustes › Memória |
| Nenhum sensor de movimento oferecido aos plugins | `motion` |

O firmware em si não tem código de nenhuma plataforma.

## Próximos passos, em ordem

1. **Base de plugins, toda geral:** permissões, o canal de mensagens, Início e Assistente, carregar ao abrir, instalar pelo
   painel, Ajustes › Memória. A prova é um plugin pequeno que não tem nada a ver com o agentes.chat.
2. **Tirar o agentes.chat** do serviço e do painel.
3. **O módulo de eventos do lado do agentes.chat**, testado primeiro no servidor de testes do dono.
4. **O plugin do agentes.chat:** a interface do Charm, até fazer o que o Charm faz.
5. **Funções gerais que o Charm tinha:** lembretes, ligação sem segurar, gravação com ata.
6. **O pull request para o agentes.chat**, depois que o dono testar no gadget.

Depois disso: canal de desenvolvimento, pacotes e imagens assinados, limites da IA, Bluetooth, Alarme, avisos com voz.

## Esperando o dono

- O sinal verde para o passo 1, depois de confirmar que o modelo de plugins diz o que ele quer dizer.
- As telas novas (permissões, Plugins no painel, Memória), quando estiverem desenhadas.
- As telas de plugins já desenhadas (21 a 21e).
- Publicar o firmware 0.3.3.

## Ainda nunca testado

Chaves de voz reais (Gemini, OpenAI, ElevenLabs), uma conta real do agentes.chat, e uma conversa com um agente na placa
redonda.
