# Onde estamos

[English](status.md) · **Português**

Leia primeiro ao voltar ao projeto, e atualize no mesmo commit do trabalho. Última atualização: 22/12/2026.

## Agora

- **Publicado:** firmware 0.3.2, para a placa quadrada e a redonda.
- **Esperando o merge do dono:** o #1 no `main` (ele já tem o #2). Traz a voz e os plugins carregados pelo firmware; a
  produção então roda a migração 0009. O #3 foi fechado: punha o agentes.chat dentro do serviço.
- **Trabalho atual:** a base de plugins, num pull request novo só, seguindo o [modelo de plugins](plugin-model.pt-BR.md).

## A base de plugins

| Parte | Estado |
|---|---|
| agentes.chat fora do serviço e do painel | feito |
| Pacote no formato 2: autor, permissões, assinatura, sem número fixo | feito |
| O gadget pergunta antes de um plugin rodar, e garante o que foi permitido | feito |
| Na memória só enquanto está aberto | feito |
| Usar como Início, uma linha em Ajustes, avisos | feito; testado só no computador, nenhum plugin de verdade usa ainda |
| Ajustes › Memória | feito |
| Sensor de movimento, com o plugin Nível como prova | feito; o sentido da bolha espera alguém inclinar as duas placas |
| Instalar por Wi-Fi, pelo painel, com uma biblioteca | feito; testado na placa quadrada contra um serviço em casa: meio segundo para um pequeno, 17 s para 3 MB. Não testado na redonda, nem por https da produção |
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

- O merge do #1.
- As telas de plugins (21 a 21i), a Memória (23) e os Plugins do painel: já construídas, para aprovar ou mudar.
- Inclinar as duas placas com o Nível aberto: a bolha tem que ir para o lado mais alto.
- Guardar uma cópia da chave de assinatura num lugar seguro.
- Publicar o firmware 0.3.3.

## Ainda nunca testado

Chaves de voz reais (Gemini, OpenAI, ElevenLabs), uma conta real do agentes.chat, e uma conversa com um agente na placa
redonda.
