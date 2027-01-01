# Roadmap

[English](roadmap.md) · **Português**

O que vem a seguir, em ordem. Cada item vira issues quando começar.

## 1. Firmware core com o design system

As telas do [design system](design-system.pt-BR.md) rodando no gadget: Início e apps, Ajustes com
rolagem, Brilho e Volume que mudam de verdade, Cronômetro, Timer e Pomodoro, desligar. Primeiro na placa de bancada
Waveshare.

## 2. Wi-Fi por QR

A [página de configuração](setup-page.pt-BR.md): a rede própria do gadget, o QR na tela, a página no celular e os
campos que os plugins acrescentam. Pronto: até 5 redes salvas, adicionadas pelo celular.

## 3. Serviço e painel

O painel e o serviço aceitam inglês, português do Brasil e francês independentemente do gadget (decisão 156).

O [serviço](service.pt-BR.md) na internet (`pockon.cubo.company`), com o painel no visual do design system: login,
ligar um gadget à conta com um código na tela dele, e o estado do gadget (versão, bateria, rede, online). Pronto. As atualizações passam por ele.

## 4. Atualização pela internet (OTA)

Para o código que sobe no repositório chegar ao gadget sem cabo. Pronto: uma tag gera a release, o serviço avisa o
gadget, o gadget baixa do GitHub, confere o SHA-256, reinicia em teste e volta sozinho se a versão nova não ligar.
Começa pelo gadget (**Ajustes › Atualizar**) ou pelo painel. Veja [Atualização pela internet](updates.pt-BR.md).

Próximo: um canal de desenvolvimento (um build do `main` a cada push) e imagens assinadas antes da primeira release
pública.

## 5. Voz

Segurar para falar: o serviço ouve, responde e fala com as chaves do dono. Pronto. Veja [Voz](voice.pt-BR.md).

Mais adiante: um aviso que já chega com voz.

## 6. Limites da IA

Uma tela com quanto falta de cada ferramenta de IA na janela de uso, em barras de segmentos: Claude Code, Codex e
outras. A cor da barra segue o quanto está cheia (amarelo, depois laranja a partir de 70 %, vermelho a partir de
90 %), com quando renova.

O gadget não consegue ler esses limites sozinho: um programa no computador, junto das ferramentas, lê e envia para o
gadget pela API do core. Qual fonte cada ferramenta oferece fica para estudar quando isso começar.

## 7. Plugins carregados pelo firmware

Um plugin fica numa área própria da flash. Quando o gadget liga, o core o carrega e ele estende o firmware.
Feito, com instalação por USB: veja [Plugins](plugins.pt-BR.md). Depois: por Wi-Fi pelo painel, e assinado.

## 8. Plugins como diz o modelo

Permissões, um canal de mensagens, Início e Assistente, instalar pelo painel e Ajustes › Memória, tudo geral. É o próximo:
os passos estão em [Onde estamos](status.pt-BR.md), e as regras em [O modelo de plugins](plugin-model.pt-BR.md).

## 9. O cérebro

O agente do próprio Pockon, um para todos os gadgets de uma conta, com memória, cartões e lembretes. O serviço, o painel e a
parte do gadget estão feitos, e também os serviços que ele conecta: veja [O cérebro](brain.pt-BR.md).

## 10. O plugin do agentes.chat

A interface inteira do Charm num pacote, que fala com o agentes.chat pelo MCP oficial dele: nada muda do lado deles (decisão 123).

## 11. Outras plataformas

Cada uma um plugin próprio, dentro do [modelo de plugins](plugin-model.pt-BR.md). Estudadas no código em 26/12/2026, e feitas
nesta ordem (decisão 120).

| Plataforma | Como o Pockon falaria com ela | O que falta |
|---|---|---|
| Tucano | um [tradutor](translators.pt-BR.md) no plugin, pela entrada que o aplicativo de celular do próprio Tucano usa; a pessoa informa o endereço e um código de conexão | o campo do código no painel; as duas placas; um Tucano que está só no computador da pessoa, que o serviço não alcança |
| Orca | um [tradutor](translators.pt-BR.md#um-pareamento) no plugin, pareado como o app de celular dele, pelo Orca Relay ou em casa: feito (decisão 143) | o relay de verdade e as placas; o protocolo não é uma API pública, e pode mudar |
| T3 Code | um [tradutor](translators.pt-BR.md#um-pareamento) no plugin, pareado como mais um aparelho pelo link que a pessoa cria, pelo T3 Connect ou em casa: feito (decisão 145) | o T3 Connect de verdade e as placas; o protocolo não é uma API pública, e pode mudar |
| OpenBot (por último) | o servidor MCP dele com a chave da pessoa: listar, mandar, esperar, parar | aprovar, e ser avisado do que acontece |

O logotipo de uma plataforma é usado só como ícone do plugin dela e em vídeo que mostra a integração.

## Mais adiante: pessoas e workspaces (ideia, não começada)

Hoje uma pessoa só cuida de todos os gadgets de um serviço. A ideia: um **workspace** para o qual se convidam pessoas,
com permissões próprias. A pessoa liga o gadget dela ao workspace, ou um admin liga vários e diz quem cuida de qual. O
que um agente alcança seguiria o que a pessoa que o permitiu alcança.
