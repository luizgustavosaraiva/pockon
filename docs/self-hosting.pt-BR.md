# O seu próprio Pockon, no seu servidor

[English](self-hosting.md) · **Português**

O painel, o banco de dados e o computador do agente, em contêineres. São três jeitos, com o mesmo resultado:

| Você tem | Use |
|---|---|
| Um terminal num servidor, ou um computador em casa | [O instalador](getting-started.pt-BR.md): um comando, com HTTPS junto |
| Só o Docker, em qualquer sistema, Windows também | [Os comandos do Docker Compose](#só-com-o-docker-compose) |
| Dokploy, Coolify, Portainer ou outra plataforma que aceite um arquivo compose | [Um arquivo para colar](#colar-numa-plataforma) |

Precisa de uma máquina amd64 ou arm64 com uns 2 GB de memória livres: o computador do agente pode usar 1 GB deles.

Não instale nenhum banco: o PostgreSQL 18 já está no arquivo compose, num contêiner só dele, com o disco num volume. Ele não abre porta para fora,
e a senha é criada sozinha.

## Só com o Docker Compose

No Linux ou no Mac, troque `192.168.0.10` pelo endereço do seu computador na rede (no Linux, `hostname -I`; no Mac, `ipconfig getifaddr en0`):

```sh
mkdir pockon && cd pockon
curl -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
printf 'PUBLIC_URL=http://192.168.0.10:8080\nLISTEN=8080\n' > .env
docker compose up -d --wait
docker compose logs pockon
```

No Windows, no PowerShell, com o Docker Desktop aberto (o endereço é achado sozinho):

```powershell
mkdir pockon; cd pockon
curl.exe -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
$ip = (Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress
"PUBLIC_URL=http://${ip}:8080", "LISTEN=8080" | Set-Content -Encoding ascii .env
docker compose up -d --wait
docker compose logs pockon
```

A última linha mostra o endereço e **o código** da primeira conta. No gadget, o endereço do **Painel** é esse mesmo. Se o Windows perguntar, deixe o
Docker usar a rede privada.

Escolha um jeito só para cada pasta: o instalador guarda as senhas no `.env`, e este arquivo as guarda em volumes.

## Colar numa plataforma

1. Copie o [`platform.yml`](../service/selfhost/platform.yml) inteiro.
2. Crie um serviço compose com ele, e preencha **uma** variável: `PUBLIC_URL`, o endereço que você vai abrir, como
   `https://pockon.exemplo.com`.
3. Aponte o domínio para o serviço **`pockon`**, porta **3000**, com HTTPS.
4. Publique e abra o registro (log) do `pockon`: ele mostra o endereço e **o código** da primeira conta. Crie a sua. Daí em diante ninguém
   mais cria conta ali, e o código não aparece mais.

As senhas e as chaves nascem na primeira subida e ficam nos volumes: não há nada para inventar nem colar.

| Plataforma | Onde |
|---|---|
| **Dokploy** | Um serviço **Compose** novo com o arquivo colado como fonte; a variável em **Environment**; o domínio em **Domains**, serviço `pockon`, porta 3000 do contêiner. Uma troca de domínio só vale na próxima publicação |
| **Coolify** | **+ New › Docker Compose Empty**; a variável em **Environment Variables**; o domínio em **Domains**, serviço `pockon`, escrito com a porta: `https://pockon.exemplo.com:3000`. Essa porta é só para o proxy dele: no `PUBLIC_URL` ela não vai |
| **Portainer** | **Stacks › Add stack › Web editor**; a variável na mesma página; **Deploy the stack**. Ele não traz domínio: veja abaixo |

**Sem um proxy próprio**, como no Portainer: sem `LISTEN`, o serviço só responde dentro da máquina, numa porta livre. `LISTEN=8080` abre para
a rede. Use isso em casa, com `PUBLIC_URL=http://192.168.0.10:8080`. Na internet, ponha um proxy com HTTPS na frente, ou use o
instalador, que já traz um.

## Atualizar, e guardar uma cópia

- **Para atualizar** numa plataforma, publique de novo; com os comandos, `docker compose pull` e `docker compose up -d` na pasta `pockon`: ele busca as imagens mais novas. O banco se ajusta sozinho, e nada se perde.
- **Copie os volumes `db`, `keys`, `data`, `computer` e `computer-key` juntos.** O `keys` abre o que está cifrado no `db`: um sem o outro não
  vale nada. Apagar os volumes apaga a conta, a memória e os arquivos.
- Com o Parakeet baixado ([Voz](voice.pt-BR.md#no-seu-próprio-servidor)), o `data` tem 672 MB a mais, e a cópia também. Se quiser, apague-o em
  **IA** antes de copiar: ele volta com um toque.

No seu computador, dentro da pasta `pockon` (no Windows, no PowerShell, são as mesmas linhas):

```sh
docker compose stop
docker run --rm -v pockon_db:/v/db -v pockon_data:/v/data -v pockon_computer:/v/computer -v pockon_keys:/v/keys -v pockon_computer-key:/v/computer-key -v "$PWD":/out busybox tar czf /out/pockon-backup.tgz -C /v .
docker compose start
```

Guarde o `pockon-backup.tgz` e o `.env` num lugar seguro: juntos, abrem tudo. Para voltar, aqui ou em outra máquina, com o `compose.yml`, o `.env`
e a cópia na pasta `pockon`. Isso troca o que estiver lá pelo que está na cópia:

```sh
docker compose create
docker compose stop
docker run --rm -v pockon_db:/v/db -v pockon_data:/v/data -v pockon_computer:/v/computer -v pockon_keys:/v/keys -v pockon_computer-key:/v/computer-key -v "$PWD":/in busybox sh -c 'rm -rf /v/*/* && tar xzf /in/pockon-backup.tgz -C /v'
docker compose up -d --wait
```

## Está tudo ligado?

`https://seu-endereco/api/health` responde com `"ok": true`. Ali, `computer` é `ok` quando o agente tem o computador dele, e `silent`
quando o serviço não o alcança.

| O que você vê | O que fazer |
|---|---|
| A publicação para pedindo `PUBLIC_URL` | Preencha e publique de novo |
| `PUBLIC_URL has to be only the address` no registro | Tire o que vem depois do domínio |
| A página abre e o login não fica | O `PUBLIC_URL` não é o endereço do navegador: os dois têm de ser iguais, com o https |
| O gadget não alcança | Ele usa o mesmo endereço: abra no celular, com o Wi-Fi desligado |

## Cada ajuste

Todo ajuste [do serviço](service.pt-BR.md) pode vir num arquivo: `BETTER_AUTH_SECRET_FILE=/run/secrets/auth`, por exemplo, com o
nome e `_FILE`. É assim que o `platform.yml` faz, e serve também para os segredos do próprio Docker.
