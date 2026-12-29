# O seu próprio Pockon, no seu servidor

[English](self-hosting.md) · **Português**

O painel, o banco de dados e o computador do agente, em contêineres. São dois jeitos, com o mesmo resultado:

| Você tem | Use |
|---|---|
| Um terminal num servidor, ou um computador em casa | [O instalador](getting-started.pt-BR.md): um comando, com HTTPS junto |
| Dokploy, Coolify, Portainer ou outra plataforma que aceite um arquivo compose | O arquivo abaixo |

Precisa de uma máquina amd64 ou arm64 com uns 2 GB de memória livres: o computador do agente pode usar 1 GB deles.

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

- **Para atualizar,** publique de novo: ele busca as imagens mais novas. O banco se ajusta sozinho, e nada se perde.
- **Copie os volumes `db`, `keys`, `data`, `computer` e `computer-key` juntos.** O `keys` abre o que está cifrado no `db`: um sem o outro não
  vale nada. Apagar os volumes apaga a conta, a memória e os arquivos.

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
