# Comece a usar

[English](getting-started.md) · **Português**

Da caixa até falar com um agente. Você precisa de três coisas:

- uma [placa que o Pockon conhece](../boards/README.pt-BR.md): a Waveshare ESP32-S3-Touch-LCD-1.54 (quadrada) ou a
  ESP32-S3-Touch-AMOLED-1.75C (redonda), e um cabo USB **de dados**;
- um computador que fique ligado, ou um servidor, com [Docker](https://docs.docker.com/engine/install). É onde fica o seu
  painel: cada pessoa tem o próprio, e nada passa por nós;
- um plano do Claude ou do ChatGPT, ou uma chave de IA, e mais uma chave de voz, se quiser falar com o Assistente do Pockon ou por voz com os seus agentes.

## 1. Grave a placa

1. Na [última versão](https://github.com/luizgustavosaraiva/pockon/releases/latest), baixe o arquivo da sua placa que termina
   em **`-full.bin`**: `waveshare-154` é a quadrada, `waveshare-amoled-175c` é a redonda.
2. Ligue a placa no computador e abra o [gravador da Espressif](https://espressif.github.io/esptool-js/) no Chrome ou no
   Edge. É a página oficial do fabricante do chip, e nada precisa ser instalado.
3. Em **Program**, aperte **Connect** e escolha a placa. Ponha o endereço **`0x0`**, escolha o arquivo e aperte **Program**.
4. Quando terminar, tire e ponha o cabo. O Pockon liga.

Nenhuma placa na lista? Segure o botão BOOT enquanto liga o cabo, ou troque de cabo: muitos só carregam. Isso apaga o que
havia na placa; para guardar o firmware de fábrica antes, veja a página da sua placa.

Quem prefere o terminal: `esptool --chip esp32s3 write-flash 0 pockon-…-full.bin`.

Só a primeira vez é pelo cabo. Depois, o gadget avisa quando há versão nova e atualiza pelo Wi-Fi.

## 2. Suba o seu painel

Primeiro o Docker: no Windows e no Mac, instale o [Docker Desktop](https://docs.docker.com/get-started/get-docker/) e deixe aberto. No
Linux, o instalador abaixo oferece instalar. **O banco de dados vem junto**, em outro contêiner: não há nada para instalar nem configurar.

**Em casa, no Linux ou no Mac**, para gadgets no mesmo Wi-Fi:

```sh
curl -fsSLO https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/install.sh
sh install.sh
```

**Em casa, no Windows**, no PowerShell:

```powershell
mkdir pockon; cd pockon
curl.exe -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
$ip = (Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress
"PUBLIC_URL=http://${ip}:8080", "LISTEN=8080" | Set-Content -Encoding ascii .env
docker compose up -d --wait
docker compose logs pockon
```

O código da primeira conta aparece no fim, no registro. Prefere só o Docker Compose também no Linux ou no Mac?
[São cinco linhas](self-hosting.pt-BR.md#só-com-o-docker-compose).

**Num servidor**, para usar em qualquer lugar. Aponte um domínio para ele antes, e deixe as portas 80 e 443 livres; o HTTPS é
feito sozinho:

```sh
curl -fsSLO https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/install.sh
sh install.sh pockon.seudominio.com
```

No fim ele mostra **o endereço** e **um código**. Abra o endereço, crie a sua conta com o código, e o painel é seu: ninguém
mais cria conta nele.

- **Atualizar:** com o instalador, rode o mesmo comando de novo, no mesmo lugar. No Windows, dentro da pasta `pockon`,
  `docker compose pull` e depois `docker compose up -d`. Tudo é mantido.
- **Guarde a pasta `pockon`:** o arquivo `.env` do instalador abre as suas chaves. [Como fazer uma cópia de tudo](self-hosting.pt-BR.md#atualizar-e-guardar-uma-cópia).
- Em casa, o endereço é o do computador na rede. Se o roteador der outro a ele, os gadgets perdem o painel: reserve o endereço
  no roteador. O login pelo navegador de agentes como o Claude Code, e o do agentes.chat, pedem HTTPS.
- No Dokploy, Coolify ou Portainer? [Cole um arquivo](self-hosting.pt-BR.md).

## 3. Ponha o gadget no Wi-Fi e no seu painel

1. Na primeira vez que liga, o gadget pergunta o idioma e mostra **1 DE 2: WI-FI** com um QR Code. Aponte a câmera do celular: ele
   entra na rede do gadget e uma página abre. (Depois: **Ajustes › Wi-Fi › Adicionar rede › Pelo celular**.)
2. Escolha a sua rede (2,4 GHz) e digite a senha. Em **Painel**, ponha o endereço que o instalador mostrou: `pockon.seudominio.com`,
   ou em casa o endereço inteiro, como `http://192.168.0.10:8080`.
3. O gadget mostra **2 DE 2: PAINEL**, com outro QR Code. Aponte a câmera de novo, entre no seu painel, confira se os seis números são
   os mesmos e toque em **Ligar à minha conta**. Sem câmera, digite-os em **Dispositivos › Adicionar gadget**.

Voltar deixa para depois: o gadget funciona como relógio, e o Início mostra **Falta o painel** até ele ser ligado.

## 4. Ligue a inteligência e a voz

No painel, em **IA**:

1. **Modelo** é quem pensa a resposta. Entre com o [plano do Claude ou do ChatGPT](ai-plans.pt-BR.md) que você já paga, ou escolha um
   provedor e cole a chave dele. Depois escolha o modelo e aperte **Testar**.
2. A **Transcrição** já está pronta: o seu próprio servidor escreve o que você fala, sem chave. Para errar menos, escolha ali o Parakeet ou um provedor.
3. A **Voz** é opcional e lê as respostas em voz alta: Gemini, OpenAI, ElevenLabs, Soniox ou um servidor seu.

No gadget, abra o **Assistente**, segure a tela, fale e solte. Os provedores, os modelos e os custos de cada escolha estão em
[Voz](voice.pt-BR.md) e em [O cérebro](brain.pt-BR.md). Para falar com os agentes do Tucano, nada disso é preciso: quem pensa são eles.

## 5. Instale um plugin

No painel, em **Plugins › Loja**, escolha um e aperte **Instalar**. Antes, ele mostra tudo o que pede para usar. Qualquer
plugin de fora da loja entra pelo link do GitHub dele, e removido ele volta para a loja.

### Tucano

O seu Tucano precisa estar num endereço que o painel alcança: o do Tucano Pro (`https://seunome.pro.tucano.sh`), ou o do seu
servidor. Se o painel e o Tucano estão na sua casa, serve o endereço do computador na rede.

1. No **Tucano**, abra **Configurações**, a aba **Workspace** (não a Pessoal), **Pessoas**, **Conectar um celular**.
2. Gere o código e copie o **link do app**.
3. No **Pockon**, em **Plugins › Tucano**, na engrenagem, aperte **Conectar**, escolha o gadget e cole o link. O endereço vem nele.

Os seus agentes aparecem no gadget. Cada gadget pode ter a própria conexão: gere um código para cada um.

### Orca

O Orca fica aberto no computador onde os seus agentes rodam.

1. No **Orca**, abra **Configurações › Celular**, escolha **Orca Relay** e entre na sua conta do Orca. É o que deixa o painel alcançar o seu computador.
2. Gere o código QR e aperte **Copiar código de pareamento**.
3. No **Pockon**, em **Plugins › Orca**, na engrenagem, aperte **Conectar**, escolha o gadget e cole o código.

Se o painel está na mesma casa que o computador, a opção **LAN** do Orca também serve, e não pede conta.

### T3 Code

O T3 Code fica aberto no computador onde os seus agentes rodam. O plugin não é oficial.

1. No **T3 Code**, ligue o **T3 Connect** com a sua conta. É o que deixa o painel alcançar o seu computador.
2. Em **Configurações › Compartilhamento e acesso**, aperte **Criar link**, escolha o endereço do **T3 Connect** e copie o link.
3. No **Pockon**, em **Plugins › T3 Code**, na engrenagem, aperte **Conectar**, escolha o gadget e cole o link. Ele vale uma vez e só por alguns minutos.

Se o painel está na mesma casa que o computador, o endereço da rede de casa também serve, e não pede conta.

### agentes.chat

Em **Plugins › agentes.chat**, na engrenagem, aperte **Conectar** e entre com a sua conta. Não há código.

## Algo não deu certo

| O que aparece | O que fazer |
|---|---|
| O gadget não acha a sua rede | Ela precisa ser de 2,4 GHz. Chegue mais perto do roteador |
| O gadget diz que o painel não respondeu | Confira o endereço em **Ajustes › Painel**. Em casa, o computador precisa estar ligado, e o firewall dele deixar a porta 8080 |
| O instalador diz que não ficou saudável | `cd pockon && docker compose logs pockon` mostra o motivo |
| `port is already allocated` | Outro programa usa a porta 8080. Apague a pasta `pockon` e rode `POCKON_PORT=8090 sh install.sh`; no Windows, troque 8080 por 8090 nas duas linhas do `.env` e repita `docker compose up -d --wait` |
| O endereço do computador mudou | Na pasta `pockon`, corrija `PUBLIC_URL` no `.env`, rode `docker compose up -d` e troque o endereço no gadget, em **Ajustes › Painel** |
| O Tucano não aceita o código | Ele vale por pouco tempo: gere outro. O link é o da aba **Workspace** |

Não achou? [Abra uma issue](https://github.com/luizgustavosaraiva/pockon/issues), sem colar chaves nem links de conexão.
