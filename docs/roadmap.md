# Roadmap

**English** · [Português](roadmap.pt-BR.md)

What comes next, in order. Each item becomes issues when it starts.

## 1. Core firmware with the design system

The screens of the [design system](design-system.md) running on the gadget: Home and the app pages, Settings with
scrolling, Brightness and Volume that really change, Stopwatch, Timer and Pomodoro, power off. First on the Waveshare
bench board.

## 2. Wi-Fi setup by QR

The [setup page](setup-page.md): the gadget's own network, the QR on screen, the page on the phone, and the fields
plugins add. Done: up to 5 saved networks, added from a phone.

## 3. Service and dashboard

The [service](service.md) on the internet (`pockon.cubo.company`), with the dashboard in the design system's look:
login (done), then linking a gadget to the account with a code on its screen, and the gadget's status (version,
battery, network, online). Updates come through it.

## 4. Updates over the internet (OTA)

So code pushed to the repository reaches a gadget without a cable.

- **When it looks:** every 10 minutes while on Wi-Fi, and right away from **Settings › Update**. Looking is one
  small request to the service; nothing is downloaded until the person agrees. A new version puts an icon on Home.
- **What it shows:** "New version" with the version, the size and the time it takes, and **Later** or **Update**
  ([screens](design-system.md#screens)). The update never starts by itself: from the gadget, or from the dashboard's
  **Update** button.
- **Where from:** the service, which CI feeds on every push: one file per board, with its checksum. Two channels in Settings:
  **stable** (releases, the default) and **development** (a build of `main` made by CI on every push), for whoever
  tests.
- **Safety:** the ESP32's two app slots. The new version must start and confirm itself; if it does not, the gadget
  goes back to the old one and says so on screen. Signed images before the first public release.

## 5. AI limits

A screen with how much is left of each AI tool's usage window, as segment bars: Claude Code, Codex and others.
The bar's color follows how full it is (yellow, then orange from 70 %, red from 90 %), with when it renews.

The gadget cannot read these limits itself: a program on the computer, next to the tools, reads them and sends them
to the gadget through the core's API. Which source each tool offers is to be studied when this starts.

## 6. The agentes.chat plugin

The first integration, as a plugin, and a small "devices" pull request upstream.
