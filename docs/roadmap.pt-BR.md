# Roadmap

[English](roadmap.md) · **Português**

O que vem a seguir, em ordem. Cada item vira issues quando começar.

## 1. Firmware core com o design system

As telas do [design system](design-system.pt-BR.md) rodando no gadget: Início e páginas de apps, Ajustes com
rolagem, Brilho e Volume que mudam de verdade, Cronômetro, Timer e Pomodoro, desligar. Primeiro na placa de bancada
Waveshare.

## 2. Wi-Fi por QR

A [página de configuração](setup-page.pt-BR.md): a rede própria do gadget, o QR na tela, a página no celular e os
campos que os plugins acrescentam. Pronto: até 5 redes salvas, adicionadas pelo celular.

## 3. Serviço e painel

O [serviço](service.pt-BR.md) na internet (`pockon.cubo.company`), com o painel no visual do design system: login
(pronto), depois ligar um gadget à conta com um código na tela dele, e o estado do gadget (versão, bateria, rede,
online). As atualizações passam por ele.

## 4. Atualização pela internet (OTA)

Para o código que sobe no repositório chegar ao gadget sem cabo.

- **Quando procura:** a cada 10 minutos enquanto está no Wi-Fi, e na hora em **Ajustes › Atualizar**. Procurar é
  uma requisição pequena ao serviço; nada é baixado antes de a pessoa aceitar. Uma versão nova põe um ícone na tela
  inicial.
- **O que mostra:** "Versão nova", com a versão, o tamanho e o tempo que leva, e **Depois** ou **Atualizar**
  ([telas](design-system.pt-BR.md#telas)). A atualização nunca começa sozinha: pelo gadget, ou pelo botão
  **Atualizar** do painel.
- **De onde:** o serviço, que o CI alimenta a cada push: um arquivo por placa, com a soma de verificação. Dois canais nos Ajustes:
  **estável** (releases, o padrão) e **desenvolvimento** (um build do `main` feito pelo CI a cada push), para quem
  testa.
- **Segurança:** as duas partições de app do ESP32. A versão nova precisa iniciar e se confirmar; se não, o gadget
  volta para a anterior e avisa na tela. Imagens assinadas antes da primeira release pública.

## 5. Limites da IA

Uma tela com quanto falta de cada ferramenta de IA na janela de uso, em barras de segmentos: Claude Code, Codex e
outras. A cor da barra segue o quanto está cheia (amarelo, depois laranja a partir de 70 %, vermelho a partir de
90 %), com quando renova.

O gadget não consegue ler esses limites sozinho: um programa no computador, junto das ferramentas, lê e envia para o
gadget pela API do core. Qual fonte cada ferramenta oferece fica para estudar quando isso começar.

## 6. O plugin do agentes.chat

A primeira integração, como plugin, e um pull request pequeno de "devices" no projeto oficial.
