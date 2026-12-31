# Getting started

**English** · [Português](getting-started.pt-BR.md)

From the box to talking with an agent. You need three things:

- a [board that Pockon knows](../boards/README.md): the Waveshare ESP32-S3-Touch-LCD-1.54 (square) or the
  ESP32-S3-Touch-AMOLED-1.75C (round), and a USB **data** cable;
- a computer that stays on, or a server, with [Docker](https://docs.docker.com/engine/install). Your dashboard lives there:
  each person has their own, and nothing goes through us;
- a Claude or ChatGPT plan, or an AI key, plus a voice key, to talk with Pockon's Assistant or, by voice, with your agents.

The dashboard is in Portuguese for now; its names are given here as they show.

## 1. Flash the board

1. From the [latest release](https://github.com/luizgustavosaraiva/pockon/releases/latest), download your board's file that
   ends in **`-full.bin`**: `waveshare-154` is the square one, `waveshare-amoled-175c` the round one.
2. Connect the board to the computer and open [Espressif's flasher](https://espressif.github.io/esptool-js/) in Chrome or
   Edge. It is the chip maker's own page, and nothing has to be installed.
3. Under **Program**, press **Connect** and pick the board. Set the address to **`0x0`**, choose the file and press **Program**.
4. When it ends, unplug the cable and plug it again. Pockon starts.

No board in the list? Hold the BOOT button while you plug the cable, or try another cable: many only charge. This erases what
was on the board; to keep the factory firmware first, see your board's page.

If you prefer the terminal: `esptool --chip esp32s3 write-flash 0 pockon-…-full.bin`.

Only the first time goes by cable. After it, the gadget tells you of a new version and updates over Wi-Fi.

## 2. Start your dashboard

Docker first: on Windows and on a Mac, install [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and keep it open. On
Linux, the installer below offers to install it. **The database comes along**, in a container of its own: there is nothing to install or set up.

**At home, on Linux or a Mac**, for gadgets on the same Wi-Fi:

```sh
curl -fsSLO https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/install.sh
sh install.sh
```

**At home, on Windows**, in PowerShell:

```powershell
mkdir pockon; cd pockon
curl.exe -fsSL https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/platform.yml -o compose.yml
$ip = (Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress
"PUBLIC_URL=http://${ip}:8080", "LISTEN=8080" | Set-Content -Encoding ascii .env
docker compose up -d --wait
docker compose logs pockon
```

The code for the first account shows at the end, in the log. Would you rather use only Docker Compose on Linux or a Mac too?
[It is five lines](self-hosting.md#with-docker-compose-alone).

**On a server**, to use it anywhere. Point a domain at it first, and keep ports 80 and 443 free; HTTPS is set up by itself:

```sh
curl -fsSLO https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost/install.sh
sh install.sh pockon.yourdomain.com
```

At the end it shows **the address** and **a code**. Open the address, create your account with the code, and the dashboard is
yours: nobody else can make an account on it.

- **To update:** with the installer, run the same command again, in the same place. On Windows, inside the `pockon` folder,
  `docker compose pull` and then `docker compose up -d`. Everything is kept.
- **Keep the `pockon` folder:** the installer's `.env` file opens your keys. [How to copy everything](self-hosting.md#updating-and-keeping-a-copy).
- At home, the address is the computer's on the network. If the router gives it another one, the gadgets lose the dashboard:
  reserve the address on the router. The browser login of agents such as Claude Code, and agentes.chat's, need HTTPS.
- On Dokploy, Coolify or Portainer? [Paste one file](self-hosting.md).

## 3. Put the gadget on Wi-Fi and on your dashboard

1. The first time it turns on, the gadget asks for the language and shows **1/2: WI-FI** with a QR code. Point the phone's camera at
   it: the phone joins the gadget's network and a page opens. (Later: **Settings › Wi-Fi › Add network › With the phone**.)
2. Pick your network (2.4 GHz) and type the password. Under **Dashboard**, put the address the installer showed:
   `pockon.yourdomain.com`, or at home the whole address, as in `http://192.168.0.10:8080`.
3. The gadget shows **2/2: DASHBOARD**, with another QR code. Point the camera again, sign in to your dashboard, check that the six numbers are
   the same and tap **Ligar à minha conta**. Without a camera, type them in **Dispositivos › Adicionar gadget**.

Going back leaves it for later: the gadget works as a clock, and Home shows **No dashboard yet** until it is linked.

## 4. Turn on the intelligence and the voice

In the dashboard, under **IA**:

1. **Modelo** thinks the answer. Sign in with the [Claude or ChatGPT plan](ai-plans.md) you already pay, or pick a provider and paste
   its key. Then choose the model and press **Testar**.
2. **Transcrição** is ready: your own server writes down what you say, with no key. To make fewer mistakes, pick Parakeet or a provider there.
3. **Voz** is optional, and reads the answers aloud: Gemini, OpenAI, ElevenLabs, Soniox or a server of yours.

On the gadget, open the **Assistant**, hold the screen, speak and let go. The providers and models are in [Voice](voice.md) and
[The brain](brain.md). To talk with Tucano's agents nothing of this is needed: they do the thinking.

## 5. Install a plugin

In the dashboard, under **Plugins › Loja**, pick one and press **Instalar**. It first shows everything it asks to use. A plugin
from outside the store comes in by its GitHub link, and one that is removed goes back to the store.

### Tucano

Your Tucano has to be at an address the dashboard reaches: Tucano Pro's (`https://yourname.pro.tucano.sh`), or your server's. If
the dashboard and Tucano are both at home, the computer's address on the network does.

1. In **Tucano**, open **Settings**, the **Workspace** tab (not the Personal one), **People**, **Connect a phone**.
2. Make the code and copy the **app link**.
3. In **Pockon**, under **Plugins › Tucano**, in the gear, press **Conectar**, pick the gadget and paste the link. The address
   comes in it.

Your agents show on the gadget. Each gadget may have a connection of its own: make one code for each.

### Orca

Orca stays open on the computer where your agents run.

1. In **Orca**, open **Settings › Mobile**, choose **Orca Relay** and sign in to your Orca account. It is what lets the dashboard reach your computer.
2. Generate the QR code and tap **Copy pairing code**.
3. In **Pockon**, under **Plugins › Orca**, on the gear, tap **Connect**, choose the gadget and paste the code.

If the dashboard is in the same home as the computer, Orca's **LAN** option works too, with no account.

### T3 Code

T3 Code stays open on the computer where your agents run. The plugin is unofficial.

1. In **T3 Code**, turn on **T3 Connect** with your account. It is what lets the dashboard reach your computer.
2. In **Settings › Sharing & access**, tap **Create link**, choose the **T3 Connect** address and copy the link.
3. In **Pockon**, under **Plugins › T3 Code**, on the gear, tap **Connect**, choose the gadget and paste the link. It works once and only for a few minutes.

If the dashboard is in the same home as the computer, the home network's address works too, with no account.

### agentes.chat

Under **Plugins › agentes.chat**, in the gear, press **Conectar** and sign in with your account. There is no code.

## Something went wrong

| What you see | What to do |
|---|---|
| The gadget does not find your network | It has to be a 2.4 GHz one. Move closer to the router |
| The gadget says the dashboard did not answer | Check the address in **Settings › Dashboard**. At home, the computer has to be on, and its firewall has to let port 8080 in |
| The installer says it is unhealthy | `cd pockon && docker compose logs pockon` shows the reason |
| `port is already allocated` | Another program uses port 8080. Delete the `pockon` folder and run `POCKON_PORT=8090 sh install.sh`; on Windows, change 8080 to 8090 on both lines of `.env` and repeat `docker compose up -d --wait` |
| The computer's address changed | In the `pockon` folder, correct `PUBLIC_URL` in `.env`, run `docker compose up -d`, and change the address on the gadget, under **Settings › Dashboard** |
| Tucano does not take the code | It lasts a short time: make another. The link is the one in the **Workspace** tab |

Not here? [Open an issue](https://github.com/luizgustavosaraiva/pockon/issues), without pasting keys or connection links.
