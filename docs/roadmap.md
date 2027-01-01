# Roadmap

**English** · [Português](roadmap.pt-BR.md)

What comes next, in order. Each item becomes issues when it starts.

## 1. Core firmware with the design system

The screens of the [design system](design-system.md) running on the gadget: Home and the apps, Settings with
scrolling, Brightness and Volume that really change, Stopwatch, Timer and Pomodoro, power off. First on the Waveshare
bench board.

## 2. Wi-Fi setup by QR

The [setup page](setup-page.md): the gadget's own network, the QR on screen, the page on the phone, and the fields
plugins add. Done: up to 5 saved networks, added from a phone.

## 3. Service and dashboard

The dashboard and service support English, Brazilian Portuguese and French independently of the gadget (decision 156).

The [service](service.md) on the internet (`pockon.cubo.company`), with the dashboard in the design system's look:
login, linking a gadget to the account with a code on its screen, and the gadget's status (version, battery,
network, online). Done. Updates come through it.

## 4. Updates over the internet (OTA)

So code pushed to the repository reaches a gadget without a cable. Done: a tag makes a release, the service tells the
gadget, the gadget downloads from GitHub, checks the SHA-256, restarts on trial and goes back by itself if the new
version does not start. Started from the gadget (**Ajustes › Atualizar**) or the dashboard. See
[Updates over the internet](updates.md).

Next: a development channel (a build of `main` on every push) and signed images before the first public release.

## 5. Voice

Hold to talk: the service hears, answers and speaks with the owner's keys. Done. See [Voice](voice.md).

Later: a notice that arrives already with a voice.

## 6. AI limits

A screen with how much is left of each AI tool's usage window, as segment bars: Claude Code, Codex and others.
The bar's color follows how full it is (yellow, then orange from 70 %, red from 90 %), with when it renews.

The gadget cannot read these limits itself: a program on the computer, next to the tools, reads them and sends them
to the gadget through the core's API. Which source each tool offers is to be studied when this starts.

## 7. Plugins loaded by the firmware

A plugin lives in its own area of the flash. When the gadget turns on, the core loads it and it extends the firmware.
Done, installed by USB: see [Plugins](plugins.md). Later: by Wi-Fi from the dashboard, and signed.

## 8. Plugins as the plugin model says

Permissions, a message channel, Home and Assistant, installing from the dashboard and Settings › Memory, all general. Next:
the steps are in [Where we are](status.md), and the rules in [The plugin model](plugin-model.md).

## 9. The brain

Pockon's own agent, one for all the gadgets of an account, with memory, cards and reminders. The service, the dashboard and
the gadget's part are done, and so are the services it connects to: see [The brain](brain.md).

## 10. The agentes.chat plugin

The Charm's whole interface in one package, which speaks to agentes.chat by its official MCP: nothing changes on their side (decision 123).

## 11. Other platforms

Each one a plugin of its own, under [the plugin model](plugin-model.md). Studied in their code on 2026-12-26, and made in this order (decision 120).

| Platform | How Pockon would talk to it | What is missing |
|---|---|---|
| Tucano | a [translator](translators.md) in the plugin, over the way in that Tucano's own phone app uses; the person gives the address and a pairing code | the code's field in the dashboard; both boards; a Tucano that is only on the person's computer, which the service does not reach |
| Orca | a [translator](translators.md#a-pairing) in the plugin, paired as its phone app, through Orca Relay or at home: done (decision 143) | the real relay and the boards; its protocol is not a public API, and may change |
| T3 Code | a [translator](translators.md#a-pairing) in the plugin, paired as one more device by the link that the person creates, through T3 Connect or at home: done (decision 145) | the real T3 Connect and the boards; its protocol is not a public API, and may change |
| OpenBot (last) | its MCP server with the person's key: list, send, wait, stop | approving, and being told of events |

A platform's logo is used only as its plugin's icon and in a video that shows the integration.

## Later: people and workspaces (an idea, not started)

Today one person takes care of every gadget of a service. The idea: a **workspace** people are invited to, with
permissions of their own. A person links their gadget to the workspace, or an admin links several and says who takes
care of which. What an agent may reach would follow from what the person who allowed it may reach.
