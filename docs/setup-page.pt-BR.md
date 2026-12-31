# Página de configuração

[English](setup-page.md) · **Português**

Como um Pockon entra no Wi-Fi pelo celular; o redondo também faz isso [sozinho](#no-próprio-gadget). O gadget abre uma rede própria e mostra um QR Code; o celular entra nela e
abre uma página que o próprio gadget serve. A página é feita com o [design system](design-system.pt-BR.md), então
tem a cara do gadget.

![A página de configuração num celular](../design/preview/setup-page.png)

## Os passos

1. Sem Wi-Fi salvo, ou em **Ajustes › Wi-Fi › Conectar**, o gadget procura as redes em volta (uns 2 s), escolhe o canal
   mais livre para a dele e abre uma rede chamada `Pockon-XXXX` (os últimos
   dígitos do endereço dele) e mostra o QR Code na tela.
2. A câmera do celular lê o QR e entra nessa rede. O celular abre a página sozinho (o gadget responde qualquer
   endereço com ela), ou a pessoa abre `http://192.168.4.1`.
3. A pessoa escolhe a rede, digita a senha e toca em **Conectar**.
4. O gadget tenta a rede e mostra o resultado na página e na tela dele. Se der certo, fecha a rede própria 5 segundos
   depois, quando a página já mostrou "Conectado", e o celular volta sozinho para o Wi-Fi dele; a tela do gadget
   mostra o resultado até o OK. Se falhar, diz o motivo (senha errada, rede fora de alcance, outro tipo de segurança) e mantém a página
   aberta. Enquanto a rede própria está aberta, o gadget não procura outra sozinho, para o celular não cair; sair da tela,
   ou a tela apagar, fecha.

## No próprio gadget

Onde o vidro tem pelo menos 40 mm de largura (a placa redonda), **Adicionar rede** lista as redes em volta, e a senha é
digitada na tela. A lista termina com o celular (os passos acima), outra rede pelo nome, e uma nova busca.

- O teclado inteiro é um alvo só. A tecla sob o dedo aparece grande acima dele, deslizar vai para outra tecla e soltar
  digita. Segurar o apagar continua apagando.
- O shift vale para uma letra; duas vezes seguidas, ele fica. `123` e `#+=` têm todos os outros caracteres que uma senha pode ter.
- A senha aparece como é digitada; o olho esconde. O OK acende com 8 caracteres. Ela só é guardada enquanto a tela dela
  está aberta ou a rede está sendo testada, para uma senha recusada poder ser corrigida.
- Uma rede aberta conecta na hora. O nome digitado pode ser de uma rede fora de alcance: ela fica salva para depois.

O desenho é `design/keyboard.py`; o código fica em `gadget/src/ui.c` (`scr_nets`, `scr_keys`, `scr_join`), e a placa dá
`wifi_look`, `wifi_heard` e `wifi_join`.

## O que é do core e o que o plugin acrescenta

A parte do Wi-Fi é do core. Tudo o que é de um client (onde fica o servidor, uma conta, um token) vem do plugin
desse client: o plugin acrescenta uma **seção** com os próprios campos, e a página desenha. O plugin do
agentes.chat, por exemplo, acrescenta o endereço do servidor.

## A API

A página é um arquivo só, `gadget/web/setup.html`, sem fontes nem scripts da internet. Ela fala com o gadget por
estas chamadas:

`GET /api/setup`

```json
{
  "language": "pt-BR",
  "device": {"name": "Pockon-4F2A", "version": "1.0.0", "board": "Waveshare ESP32-S3-Touch-LCD-1.54"},
  "looking": false,
  "networks": [{"ssid": "Casa", "rssi": -48, "secure": true}],
  "sections": [{"id": "example", "title": "Service", "fields": [
    {"id": "base_url", "label": "Endereço do servidor", "type": "url", "placeholder": "https://service.example.com",
     "required": true, "hint": "O endereço do serviço com que este plugin conversa."}]}]
}
```

As redes são as ouvidas antes de a rede do gadget abrir, então a resposta é imediata. `POST /api/setup/look` (o **Procurar de
novo** da página) procura outra vez: responde na hora, e `looking` fica verdadeiro até a lista nova chegar.

`POST /api/setup`

```json
{"wifi": {"ssid": "Casa", "password": "…"}, "values": {"example.base_url": "https://service.example.com"}}
```

A resposta é `{"ok": true|false, "message": "…", "detail": "…"}`: uma frase do que houve e uma de como resolver.
Testar uma rede leva até 15 segundos, então o gadget pode responder `{"pending": true, …}` na hora; a página pergunta
`GET /api/setup/status` a cada segundo, que responde do mesmo jeito até sair o resultado. O
`type` de um campo é `text`, `url`, `password` ou `number`; rótulos e dicas vêm no idioma do gadget. A senha
de um Wi-Fi é vazia ou tem de 8 a 64 caracteres; outra coisa é recusada na hora. Uma senha nunca volta no `GET`.

## Mudar a página

Edite [`design/setup.template.html`](../design/setup.template.html) e rode `python3 design/web.py`: ele coloca na
página os tokens, o logo, os ícones em pixel e os textos (as chaves `page.` de
[`gadget/translations/`](languages.pt-BR.md)). A página tem todos os idiomas; o build do firmware
empacota uma para cada (`tools/pack_page.py`: só os textos daquele idioma, em gzip, de 36 KB para 7) e o gadget serve a do
idioma dele. Abra `gadget/web/setup.html?demo` no navegador para ver com dados de exemplo, sem gadget, e `?demo&lang=en` em
inglês.

## O que a deixa rápida

Até a 0.3.9 a página podia levar muitos segundos, ou nunca mostrar as redes. Medido na placa redonda com um computador no
lugar do celular, antes e depois: a página, de 3 s ou nunca para 0,02 s; a lista, de nunca para 0,01 s; pacotes perdidos, de
90% ou mais para nenhum.

- **O canal é escolhido.** Era sempre o 1, e um roteador forte no canal 4 o abafava. Agora é o mais livre entre 1, 6 e 11, ou o do
  roteador quando o gadget está num (o rádio tem um canal só).
- **O gadget procura as redes antes de abrir a dele.** Procurar ocupa o rádio, e isso acontecia enquanto a página esperava.
- **O rádio fica acordado** enquanto a rede do gadget está aberta.
- **As verificações do próprio celular** recebem as respostas do exemplo de portal da Espressif, as do iPhone também, para a
  página abrir sozinha; o endereço dela também vai junto com o IP do celular (opção 114 do DHCP).

## Uma rede que não está na lista

**Outra rede** recebe um nome e uma senha (vazia numa rede aberta). É por onde entra uma rede oculta, e o hotspot do
próprio celular que está na página: esse só pode ligar depois que o celular sai da rede do gadget. Por isso uma rede
digitada (`"typed": true` em `wifi`) que não está ao alcance é salva mesmo assim, a resposta é "Rede salva", e o gadget
procura por ela, junto com as outras salvas, sempre que estiver sem rede. Ele não larga uma rede que funciona para entrar
nessa. Uma senha errada continua sendo recusada quando a rede responde.

## Ir para uma rede salva

**Ajustes › Wi-Fi**, uma rede salva, **Conectar**: o gadget sai da rede em que está, vai para essa e passa a tentá-la
primeiro. Com o Wi-Fi desligado, ele liga. Uma rede que não responde é tentada duas vezes, pois o hotspot de um celular
pode demorar um pouco. Se não der certo, a tela diz o motivo e o gadget segue para as outras salvas: para nunca usar uma
delas, esqueça-a.

## O endereço do painel

A página tem uma seção própria, "Painel", com o endereço do [serviço](service.pt-BR.md) com que o gadget fala
(`panel.server`). Ele já vem preenchido quando existe um. O firmware publicado não tem endereço próprio:
sem um, o gadget não fala com ninguém, e diz isso ([ligando um gadget](service.pt-BR.md#ligando-um-gadget)).

Com o gadget já numa rede, o `GET /api/setup` diz qual em `connected`, a página põe o endereço primeiro, e o `POST` pode vir sem `wifi`:
só o endereço muda.

- Só `nome` ou `nome:porta`, com `https://` ou nada antes. O `http` simples só é aceito em casa (`localhost`, `*.local`,
  `10.*`, `127.*`, `172.16.*` a `172.31.*`, `192.168.*`), pois o token do gadget vai em todo pedido.
- Outro endereço é outra conta: o gadget guarda o token **antes** de falar com o serviço novo, descarta os avisos e a
  atualização que tinha e mostra um código novo para ligar.
- Até 5 painéis em que ele já esteve ligado ficam salvos, cada um com o próprio token, que nunca vai para outro (NVS `pockon`/`panels`).
  **Ajustes › Painel** mostra a lista, com o que está em uso primeiro: um salvo tem **Conectar**, que não pede código enquanto o gadget
  ainda estiver naquela conta, e **Esquecer**. Um que tirou o gadget da conta sai da lista.
  A tela diz que está conectando desde o toque, e só diz que está ligada depois que aquele painel respondeu.
- **Novo painel** abre esta página ou, num vidro em que o teclado cabe, também deixa digitar o endereço no gadget.
- Um painel que não responde: o gadget mostra o endereço em uso, com **Endereço** para trocar e **Tentar**.
- Um gadget ligado antes da 0.3.20, cujo firmware trazia um endereço dentro, continua nele: ele é anotado quando a versão nova liga.
