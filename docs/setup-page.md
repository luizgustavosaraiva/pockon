# Setup page

**English** · [Português](setup-page.pt-BR.md)

How a Pockon gets onto Wi-Fi from a phone; the round one can also do it [by itself](#on-the-gadget-itself). The gadget opens its own network and shows a QR code; the phone
joins it and opens a page the gadget serves. The page is built from the [design system](design-system.md), so it
looks like the gadget.

![The setup page on a phone](../design/preview/setup-page.png)

## The steps

1. With no Wi-Fi saved, or from **Settings › Wi-Fi › Connect**, the gadget looks for the networks around (about 2 s), picks
   the freest channel for its own and opens a network named `Pockon-XXXX` (the last digits of its address) and shows the QR code on screen.
2. The phone's camera reads the QR and joins that network. The phone then opens the setup page by itself (the
   gadget answers every address with it), or the person opens `http://192.168.4.1`.
3. The person picks a network, types the password and taps **Connect**.
4. The gadget tries the network and tells the result on the page and on its own screen. On success it closes its
   network 5 seconds later, once the page has shown "Connected", and the phone goes back to its own Wi-Fi by
   itself; the gadget's screen keeps the result until OK. On failure it says why (wrong password, network out of reach, another kind of security) and
   keeps the page open. While its own network is open the gadget looks for no other by itself, so the phone stays on it;
   leaving the screen, or the screen going off, closes it.

## On the gadget itself

Where the glass is at least 40 mm wide (the round board), **Add network** lists the networks around, and the password is
typed on the screen. The list ends with the phone (the steps above), another network by its name, and another look.

- The whole keyboard is one target. The key under the finger shows large above it, sliding goes to another key and lifting
  types. Holding erase goes on erasing.
- Shift is for one letter; twice in a row it stays. `123` and `#+=` have every other character a password may have.
- The password shows as it is typed; the eye hides it. OK lights up at 8 characters. It is kept only while its screen is
  open or its network is being tried, so a refused one can be corrected.
- An open network is joined at once. A typed name may be of a network out of reach: it is saved for later.

The drawing is `design/keyboard.py`; the code is in `gadget/src/ui.c` (`scr_nets`, `scr_keys`, `scr_join`), and the board
gives `wifi_look`, `wifi_heard` and `wifi_join`.

## What the core gives, and what a plugin adds

The Wi-Fi part is the core's. Everything about a client (where its server is, an account, a token) comes from that
client's plugin: a plugin adds a **section** with its own fields, and the page draws them. The agentes.chat plugin,
for example, adds its server's address.

## The API

The page is one file, `gadget/web/setup.html`, with no fonts or scripts from the internet. It talks to the gadget
through these calls:

`GET /api/setup`

```json
{
  "language": "en",
  "device": {"name": "Pockon-4F2A", "version": "1.0.0", "board": "Waveshare ESP32-S3-Touch-LCD-1.54"},
  "looking": false,
  "networks": [{"ssid": "Home", "rssi": -48, "secure": true}],
  "sections": [{"id": "example", "title": "Service", "fields": [
    {"id": "base_url", "label": "Server address", "type": "url", "placeholder": "https://service.example.com",
     "required": true, "hint": "The address of the service this plugin talks to."}]}]
}
```

The networks are the ones heard before the gadget's own opened, so the answer is immediate. `POST /api/setup/look` (the page's
**Look again**) looks again: it answers at once, and `looking` is true until the new list is in.

`POST /api/setup`

```json
{"wifi": {"ssid": "Home", "password": "…"}, "values": {"example.base_url": "https://service.example.com"}}
```

The answer is `{"ok": true|false, "message": "…", "detail": "…"}`: one sentence of what happened, one of how to fix
it. Trying a network takes up to 15 seconds, so the gadget may answer `{"pending": true, …}` at once; the page then
asks `GET /api/setup/status` every second, which answers the same way until the result is in. A field's `type` is one of `text`, `url`, `password` or `number`; labels and hints come in the
gadget's language. A Wi-Fi password is empty or has 8 to 64 characters; anything else is refused at once.
A password is never sent back in `GET`.

## Changing the page

Edit [`design/setup.template.html`](../design/setup.template.html) and run `python3 design/web.py`: it puts the
tokens, the logo, the pixel icons and the texts (the `page.` keys of [`gadget/translations/`](languages.md)) into the
page. The page has every language; the firmware's build packs one for each (`tools/pack_page.py`: that language's texts only,
gzip, 36 KB down to 7) and the gadget serves the one of its language. Open
`gadget/web/setup.html?demo` in a browser to see it with sample data, without a gadget, and `?demo&lang=en` in English.

## What makes it quick

Until 0.3.9 the page could take many seconds, or never show the networks. Measured on the round board with a computer as the
phone, before and after: the page from 3 s or never to 0.02 s, the list from never to 0.01 s, lost packets from 90% or more to none.

- **The channel is chosen.** It was always 1; a strong router on channel 4 drowned it. Now it is the freest of 1, 6 and 11, or
  the router's own when the gadget is on one (the radio has a single channel).
- **The gadget looks for networks before its own opens.** Looking takes the radio away, and it used to happen while the page waited.
- **The radio stays awake** while the gadget's network is open.
- **The phone's own checks** get the answers Espressif's captive portal example gives, an iPhone's included, so the page
  opens by itself; the address of the page also goes with the phone's IP (DHCP option 114).

## A network that is not in the list

**Other network** takes a name and a password (empty for an open network). It is how a hidden network gets in, and the
hotspot of the very phone that is on the page: that one can only turn on after the phone leaves the gadget's network.
So a typed network (`"typed": true` in `wifi`) that is not there now is saved anyway, the answer is "Network saved", and the
gadget looks for it, with the other saved ones, every time it is without a network. It does not leave a network that
works to join this one. A wrong password is still refused when the network answers.

## Going to a saved network

**Settings › Wi-Fi**, a saved network, **Connect**: the gadget leaves the network it is on, goes to that one, and tries
it first from then on. With the Wi-Fi off it turns it on. A network that does not answer is tried twice, for a phone's
hotspot may take a moment. If it does not work the screen says why, and the gadget goes on to the other saved ones: to
never use one of them, forget it.

## The dashboard's address

The page has one section of its own, "Dashboard", with the address of the [service](service.md) the gadget talks to
(`panel.server`). It comes filled in once there is one. Released firmware has no address
of its own: without one the gadget talks to nobody, and says so ([linking](service.md#linking-a-gadget)).

With the gadget on a network already, `GET /api/setup` says which one in `connected`, the page puts the address first, and `POST` may come
without `wifi`: only the address changes.

- Only `name` or `name:port`, with `https://` or nothing before it. Plain `http` is accepted only at home (`localhost`,
  `*.local`, `10.*`, `127.*`, `172.16.*` to `172.31.*`, `192.168.*`), for the gadget's token goes with every request.
- Another address is another account: the gadget puts its token away **before** it says anything to the new service, drops
  the notices and the update it held, and shows a new code to link it.
- Up to 5 dashboards where it was linked are kept, each with its own token, which never goes to another (NVS `pockon`/`panels`).
  **Settings › Dashboard** lists them, the one in use first: a saved one has **Connect**, which asks for no code while the gadget is
  still in that account, and **Forget**. One that took the gadget out of its account leaves the list.
  The screen says it is connecting from the tap on, and says it is linked only after that dashboard answered.
- **New dashboard** opens this page, or, on a glass with room for the keyboard, also lets the address be typed on the gadget.
- A dashboard that does not answer: the gadget shows the address in use, with **Address** to change it and **Try again**.
- A gadget linked before 0.3.20, whose firmware had an address inside, keeps that one: it is written down when the new version starts.
