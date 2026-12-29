# Saving power

**English** · [Português](power.pt-BR.md)

What the Pockon does to last on the battery, taken from what the Charm measured and solved. The core decides
([`gadget/src/ui.c`](../gadget/src/ui.c), "saving power"); each board applies it (`host->power`, a `pk_power_t`).
The same rules run on every board and in the [simulator](../sim/).

## Settings

| Setting | Choices | Default |
|---|---|---|
| **Tela apaga**: the screen's time without use | 15 s, 30 s, 1, 2 or 5 min, Nunca | 30 s |
| **Economia**: the chip dozes and the radio saves | on, off | on |
| **Desligamento**: turns off by itself without use, on the battery only | 5, 15, 30 min, 1 h, Nunca | Nunca |

**Desligamento** starts as **Nunca** because a gadget that is off cannot be reached: nothing from the service would
arrive. It never turns off while the stopwatch, the timer or the pomodoro runs, while it rings or while it updates.

## The screen

- 8 seconds before the time ends the screen **dims** to a quarter of its brightness, so the person sees it coming.
  Any touch or button brings it back.
- Then it **turns off**: no light, the panel sleeps (it keeps its picture), and nothing is drawn or sent to it.
- With the screen off, the **first** touch or button **only lights it**. Nothing else happens, so a gadget in a
  pocket does not press buttons. On the square Waveshare, which has no touch interrupt, the buttons light it.
- On a board that reads touch in the dark (the round one), only a **tap** lights it: down and up within 0.6 s, without
  sliding. What stays on the glass or slides over it is a pocket or a hand, and lights nothing.
- On a lit screen, a finger that rests where it is counts as use for 10 seconds; then the screen time runs. Before
  0.3.3 any contact kept the screen lit for as long as it lasted, so a pocket could hold it on.
- **It stays lit** while it rings to be found, while an update downloads, while the timer rings, while the pairing
  code or the Wi-Fi QR code is on screen, during a [talk](voice.md).
- **It also stays lit while what it shows goes on** (decision 150): the Assistant or its work screen while it works, the stopwatch, the
  timer and the pomodoro while they run, and a plugin that says that somebody works there (`busy`). At most 30 minutes after the
  last touch, and turning it off by hand always works. Any other screen, Settings too, turns off at its time.

## Reachable while dozing

This is the point of it all: with the screen off and the chip dozing, the link to the service stays open. Whatever
arrives (finding the gadget, an update, and later approvals, notices and reminders) wakes the chip, the core calls
`pk_ui_wake`, and the screen lights with the news. The simulator test checks it: dark and dozing, a request to find
the gadget lights the screen and rings in under 2 seconds.

| State | Chip | Radio |
|---|---|---|
| Screen on | 80 MHz between frames, 240 MHz to draw and play | sleeps between beacons (`PK_RADIO_SAVE`) |
| Screen off, on the battery, Economia on | dozes (light sleep), a button wakes it | wakes every few beacons, about 300 ms (`PK_RADIO_DEEP`) |
| Screen off, on a cable | does not doze | `PK_RADIO_SAVE` |
| Ringing, downloading or talking | does not doze | no saving (`PK_RADIO_AWAKE`) |
| Economia off | never dozes | no saving |

## Where the battery goes

The gadget writes down what it did while the battery fell ([`drain.c`](../gadget/src/drain.c)): for each 5%, how long the
screen was lit and dark, how long the chip was allowed to doze and really slept, what lit the screen (touch, button or news)
and how many contacts it ignored. The log begins when the cable has been off for 30 seconds, lasts through a restart, and
stays until the cable comes off again. It is printed at the start, and by `battery` in the [debug console](debug.md):

```
UI battery 55% to 50%: lit 412 s, dark 380 s, dozing 380 s, asleep 341 s; lit by touch 9, button 1, news 0; 23 contacts ignored; 0 restarts
```

(The numbers are an example.) A long time lit points at the screen; dozing much longer than asleep, at something that
keeps waking the chip. The gadget has no sensor for the current, so it cannot say milliamperes.

## On the Waveshare

[`bench/ui/main/main.c`](../bench/ui/main/main.c), "saving power":

- `CONFIG_PM_ENABLE` and tickless idle; `esp_pm_configure` from 80 to 240 MHz with light sleep. A lock keeps the chip
  awake and is released only to doze; another holds 240 MHz only while drawing and playing sounds.
- The pins that must not change while asleep (battery latch, panel, backlight, amplifier, I2C, touch reset, buttons,
  charger) are held with `gpio_sleep_sel_dis`; the buttons wake the chip.
- The Wi-Fi joins with `listen_interval = 3`, used by the deepest saving. The slow clock is the internal
  8 MHz/256 oscillator, which drifts less than the 150 kHz RC, so the radio wakes on the right beacon.
- The codec and the amplifier turn off 3 seconds after the last sound, which also releases the I2S lock that kept
  the processor at 240 MHz.
- With the screen off the main loop reads the buttons every 50 ms and asks the core once a second.
- With a computer's USB connected the chip never dozes (`CONFIG_USJ_NO_AUTO_LS_ON_CONNECTION`), so the console keeps
  working.

## Testing

- `gadget/tests/render_ui.c`: dims at 22 s and turns off at 30 s, the first press only lights, find lights the screen
  with the radio awake, no dozing or turning off on a cable, turning off after 5 min on the battery and never with a
  clock running; a contact that rests or slides on the dark screen lights nothing, and the battery log adds up.
- `bun sim/test.ts`: the same through the real core in the simulator, with the service: dark and dozing, the
  dashboard's request to find the gadget lights the screen in under 2 seconds.
- On the board: the log prints each change (`UI power: screen off, dozing, radio deep`). The battery numbers go to
  [benchmarks](benchmarks.md) when measured.

## Measured on the Waveshare

| | v0.1.1 | with saving power |
|---|---|---|
| Free internal RAM at start | 76,435 bytes | 81,287 bytes |
| Free internal RAM after joining Wi-Fi | 75,223 bytes | 79,923 bytes |
| Drawing Ajustes / Início / Sobre | 4.6 / 1.2 / 2.6 ms | 4.8 / 1.3 / 2.6 ms (the same, within noise) |
| Dims, then off | never | 22 s and 30 s after the last use |

Powering the CPU down in light sleep (`CONFIG_PM_POWER_DOWN_CPU_IN_LIGHT_SLEEP`, about 650 uA less while dozing)
costs 13.5 KB of internal RAM with its cache restore. The Wi-Fi's code moved from internal RAM to the flash
(`CONFIG_ESP_WIFI_IRAM_OPT=n`, as on the Charm) gives back more than that. The first frame after start is slower
(6 ms instead of 1.4 ms) while the cache fills; every frame after it draws as fast as before.

On 0.3.3 (2026-12-23), made to doze with the cable on: the square board really slept 44 of 48 seconds with the screen off
and the Wi-Fi joined. The round one was not measured asleep. With the service linked and the screen off there are 78,951
bytes of internal RAM free on the square board and 107,543 on the round one.

These numbers are from before [the memory was put in order](memory.md#what-it-gave), in 0.3.24.
