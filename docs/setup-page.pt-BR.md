# Página de configuração

[English](setup-page.md) · **Português**

Como um Pockon entra no Wi-Fi sem teclado. O gadget abre uma rede própria e mostra um QR Code; o celular entra nela e
abre uma página que o próprio gadget serve. A página é feita com o [design system](design-system.pt-BR.md), então
tem a cara do gadget.

![A página de configuração num celular](../design/preview/setup-page.png)

## Os passos

1. Sem Wi-Fi salvo, ou em **Ajustes › Wi-Fi › Conectar**, o gadget abre uma rede chamada `Pockon-XXXX` (os últimos
   dígitos do endereço dele) e mostra o QR Code na tela.
2. A câmera do celular lê o QR e entra nessa rede. O celular abre a página sozinho (o gadget responde qualquer
   endereço com ela), ou a pessoa abre `http://192.168.4.1`.
3. A pessoa escolhe a rede, digita a senha e toca em **Conectar**.
4. O gadget tenta a rede e mostra o resultado na página e na tela dele. Se der certo, fecha a rede própria 5 segundos
   depois, quando a página já mostrou "Conectado", e o celular volta sozinho para o Wi-Fi dele; a tela do gadget
   mostra o resultado até o OK. Se falhar, diz o motivo (senha errada, rede fora de alcance, sem internet) e mantém a página aberta.

## O que é do core e o que o plugin acrescenta

A parte do Wi-Fi é do core. Tudo o que é de um client (onde fica o servidor, uma conta, um token) vem do plugin
desse client: o plugin acrescenta uma **seção** com os próprios campos, e a página desenha. O plugin do
agentes.chat, por exemplo, acrescenta o endereço do servidor.

## A API

A página é um arquivo só, `gadget/web/setup.html`, sem fontes nem scripts da internet. Ela fala com o gadget por
duas chamadas:

`GET /api/setup`

```json
{
  "device": {"name": "Pockon-4F2A", "version": "1.0.0", "board": "Waveshare ESP32-S3-Touch-LCD-1.54"},
  "networks": [{"ssid": "Casa", "rssi": -48, "secure": true}],
  "sections": [{"id": "agentes", "title": "agentes.chat", "fields": [
    {"id": "base_url", "label": "Endereço do servidor", "type": "url", "placeholder": "https://agentes.chat",
     "required": true, "hint": "O endereço que você abre no navegador para usar o agentes.chat."}]}]
}
```

`POST /api/setup`

```json
{"wifi": {"ssid": "Casa", "password": "…"}, "values": {"agentes.base_url": "https://agentes.chat"}}
```

A resposta é `{"ok": true|false, "message": "…", "detail": "…"}`: uma frase do que houve e uma de como resolver.
Testar uma rede leva até 15 segundos, então o gadget pode responder `{"pending": true, …}` na hora; a página pergunta
`GET /api/setup/status` a cada segundo, que responde do mesmo jeito até sair o resultado. O
`type` de um campo é `text`, `url`, `password` ou `number`; rótulos e dicas vêm no idioma do gadget. Uma senha nunca
volta no `GET`.

## Mudar a página

Edite [`design/setup.template.html`](../design/setup.template.html) e rode `python3 design/web.py`: ele coloca na
página os tokens, o logo e os ícones em pixel. Abra `gadget/web/setup.html?demo` no navegador para ver com dados de
exemplo, sem gadget.

## Uma rede que não está na lista

**Outra rede** recebe um nome e uma senha (vazia numa rede aberta). É por onde entra uma rede oculta, e o hotspot do
próprio celular que está na página: esse só pode ligar depois que o celular sai da rede do gadget. Por isso uma rede
digitada (`"typed": true` em `wifi`) que não está ao alcance é salva mesmo assim, a resposta é "Rede salva", e o gadget
entra nela assim que ela ligar. Uma senha errada continua sendo recusada quando a rede responde.

## O endereço do painel

A página tem uma seção própria, "Painel", com o endereço do [serviço](service.pt-BR.md) com que o gadget fala
(`panel.server`). Ela já vem preenchida; vazia, volta ao do firmware. É para quem tem o próprio serviço.

- Só `nome` ou `nome:porta`, com `https://` ou nada antes. O `http` simples só é aceito em casa (`localhost`, `*.local`,
  `10.*`, `127.*`, `172.16.*` a `172.31.*`, `192.168.*`), pois o token do gadget vai em todo pedido.
- Outro endereço é outra conta: o gadget apaga o token **antes** de falar com o serviço novo, descarta os avisos e a
  atualização que guardava e mostra um código novo para ligar.
- Ajustes › Painel mostra o endereço em uso, ligado ou não.
