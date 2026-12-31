# Your own Pockon, on your server

**English** · [Português](self-hosting.pt-BR.md)

The dashboard, its database and the agent's computer, in containers. Three ways, with the same result:

| You have | Use |
|---|---|
| A terminal on a server, or a computer at home | [The installer](getting-started.md#2-start-your-dashboard): one command, HTTPS included |
| Only Docker, on any system, Windows too | [The Docker Compose commands](#with-docker-compose-alone) |
| Dokploy, Coolify, Portainer or another platform that takes a compose file | [One file to paste](#pasting-it-in-a-platform) |

It needs a machine with amd64 or arm64 and about 2 GB of memory free: the agent's computer may take 1 GB of them.

Install no database: PostgreSQL 18 is already in the compose file, in a container of its own, with its disk in a volume. It opens no port to
the outside, and its password is made by itself.

## With Docker Compose alone

On Linux or a Mac, put your computer's address on the network in place of `192.168.0.10` (on Linux, `hostname -I`; on a Mac, `ipconfig getifaddr en0`):

```sh
mkdir pockon && cd pockon
curl -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
printf 'PUBLIC_URL=http://192.168.0.10:8080\nLISTEN=8080\n' > .env
docker compose up -d --wait
docker compose logs pockon
```

On Windows, in PowerShell, with Docker Desktop open (it finds the address by itself):

```powershell
mkdir pockon; cd pockon
curl.exe -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
$ip = (Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress
"PUBLIC_URL=http://${ip}:8080", "LISTEN=8080" | Set-Content -Encoding ascii .env
docker compose up -d --wait
docker compose logs pockon
```

The last line shows the address and **the code** for the first account. On the gadget, the **Dashboard** address is that same one. If Windows asks,
let Docker use the private network.

Keep to one way for each folder: the installer keeps the passwords in `.env`, and this file keeps them in volumes.

## Pasting it in a platform

1. Copy the whole of [`platform.yml`](../service/selfhost/platform.yml).
2. Make a compose service with it, and set **one** variable: `PUBLIC_URL`, the address you will open, as in
   `https://pockon.example.com`.
3. Point the domain at the service **`pockon`**, port **3000**, with HTTPS.
4. Deploy, and open the log of `pockon`: it shows the address and **the code** for the first account. Make yours. From then on nobody
   else can make an account, and the code no longer shows.

The passwords and keys are made at the first start and stay in the volumes: there is nothing to invent or to paste.

| Platform | Where |
|---|---|
| **Dokploy** | A new **Compose** service with the file pasted as its source; the variable in **Environment**; the domain in **Domains**, service `pockon`, container port 3000. A change of domain takes effect at the next deploy |
| **Coolify** | **+ New › Docker Compose Empty**; the variable in **Environment Variables**; the domain in **Domains**, service `pockon`, written with the port: `https://pockon.example.com:3000`. That port is only for its proxy: `PUBLIC_URL` goes without it |
| **Portainer** | **Stacks › Add stack › Web editor**; the variable in the same page; **Deploy the stack**. It brings no domain: see below |

**With no proxy of its own**, as in Portainer: without `LISTEN`, the service answers only inside the machine, on a free port. `LISTEN=8080` opens it
to the network. Use that at home, with `PUBLIC_URL=http://192.168.0.10:8080`. On the internet put a proxy with HTTPS in front, or use the
installer, which brings one.

## Updating, and keeping a copy

- **To update** on a platform, deploy again; with the commands, `docker compose pull` and `docker compose up -d` in the `pockon` folder: it gets the newest images. The database is brought up to date by itself, and nothing is lost.
- **Copy the volumes `db`, `keys`, `data`, `computer` and `computer-key` together.** `keys` opens what is encrypted in `db`: one without the other
  is worth nothing. Removing the volumes erases the account, the memory and the files.
- With Parakeet downloaded ([Voice](voice.md#on-your-own-server)), `data` has 672 MB more, and so has the copy. Delete it in **IA** before copying,
  if you like: it comes back with one tap.

On your computer, inside the `pockon` folder (on Windows, in PowerShell, the lines are the same):

```sh
docker compose stop
docker run --rm -v pockon_db:/v/db -v pockon_data:/v/data -v pockon_computer:/v/computer -v pockon_keys:/v/keys -v pockon_computer-key:/v/computer-key -v "$PWD":/out busybox tar czf /out/pockon-backup.tgz -C /v .
docker compose start
```

Keep `pockon-backup.tgz` and `.env` somewhere safe: together they open everything. To go back, here or on another machine, with `compose.yml`, `.env`
and the copy in the `pockon` folder. This replaces what is there with what is in the copy:

```sh
docker compose create
docker compose stop
docker run --rm -v pockon_db:/v/db -v pockon_data:/v/data -v pockon_computer:/v/computer -v pockon_keys:/v/keys -v pockon_computer-key:/v/computer-key -v "$PWD":/in busybox sh -c 'rm -rf /v/*/* && tar xzf /in/pockon-backup.tgz -C /v'
docker compose up -d --wait
```

## Is everything on?

`https://your-address/api/health` answers with `"ok": true`. In it, `computer` is `ok` when the agent has its computer, and `silent` when
the service does not reach it.

| What you see | What to do |
|---|---|
| The deploy stops asking for `PUBLIC_URL` | Set it, and deploy again |
| `PUBLIC_URL has to be only the address` in the log | Take out what comes after the domain |
| The page opens and the login does not stay | `PUBLIC_URL` is not the address in the browser: they have to be the same, https included |
| The gadget does not reach it | It uses the same address: open it on the phone, with the Wi-Fi off |

## Each setting

Every setting of [the service](service.md#settings) may come in a file instead: `BETTER_AUTH_SECRET_FILE=/run/secrets/auth`, for
example, with the name and `_FILE`. That is how `platform.yml` does it, and it works with Docker's own secrets.
