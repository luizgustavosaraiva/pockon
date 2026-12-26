# Recorder

**English** · [Português](recorder.pt-BR.md)

The gadget records a conversation and the service writes its minutes: a title, a summary, what was decided and who does
what. It belongs to Pockon itself (decision 13): it needs no platform and no plugin.

![The recorder's screens](../design/preview/recorder-round.png)

## On the gadget

1. **Gravar › Começar** (Record › Begin). The person may leave the screen, or let it go dark: a red mark on Home and on
   the lock screen says that it is still recording, and a tap on it goes back.
2. **Pausar** (Pause) stops the time and the microphone. **Parar** (Stop) asks before it ends.
3. The minutes come as a notice. **Ver** (See) opens them on the gadget, and **Ouvir** (Listen) reads them aloud.
4. On the way out it asks what becomes of the sound: **Guardar** (Keep) or **Só o texto** (Text only).

While it records, the gadget makes no click and no notice sound, does not turn itself off and does not install an update;
the Assistant and the plugins do not get the microphone, and the screen says why. A recording has up to 2 hours.

Everyone in the room should know that they are being recorded; in many places the law asks for it.

## Without internet

The recording goes on. What the service did not get yet waits in the gadget's flash, also after a restart or a power cut,
and goes by itself when the internet is back. The screen says how many minutes still fit. When nothing more fits, it
stops, says so, and keeps what it has.

It has 1 MB of its own (the `plugin` partition) and what the plugins leave free in `storage`. A half-minute takes 64 KB,
so 1 MB is about 8 minutes, and an empty `storage` some 55 more. A package is never touched, and a package installed
meanwhile goes around the recordings.

## In the dashboard

**Gravações** (Recordings) lists them, with the minutes, the whole text, the sound while there is one, and a way to try
again or erase. What becomes of the sound is chosen there: ask each time (the default), never keep it, or always keep it.
Asked and not answered, it is erased after 7 days. The text stays until the person erases it.

It needs a voice account that hears and a model account, chosen in **IA** ([Voice](voice.md#turning-it-on)). The sound
goes to the first and the text to the second, and to nobody else.

## How it travels

| Request | What it does |
|---|---|
| `POST /api/device/rec?id=&seq=&at=&started=` | One part of up to 30 s: Opus packets, each after its length in 2 bytes. The same part twice changes nothing |
| `POST /api/device/rec/end?id=` | It is over and every part was sent |
| `rec` in `POST /api/device/status` | The newest minutes that were not seen, and what the person did with them: `seen`, `again`, `keep`, `drop` |
| `POST /api/device/read?rec=` | The minutes, spoken |

- The sound is Opus at 16 kbit/s, 24 kHz, mono: about 2 KB a second, sent every half minute, so that the radio rests between
  parts.
- `409` and `410` mean that the account left the gadget or that the recording was erased in the dashboard: the gadget stops
  and forgets it. Anything else is tried again.
- The parts are turned into text as they come, four at a time, so the minutes are ready soon after the end.
- A provider that is busy is tried again for about an hour. After that the notice says what went wrong, with **Tentar de
  novo** (Try again); the sound stays until the minutes are there.
- A gadget that says nothing for 12 hours will not end its recording: the minutes are written with what arrived.

## What was tested

- The recorder's core on the computer, with real Opus: a power cut at 40 different moments, no internet, a full flash, 2
  hours, erased in the dashboard ([test](../gadget/tests/test_rec.c)).
- The whole way in the simulator of each board against the real service, with stand-ins for who hears and who writes.
- On the square board, on 2026-12-25, with the owner's own voice and model accounts:

  | What | Measured |
  |---|---|
  | Sound lost, online, offline and while an older recording is delivered | none: 0 ms behind the clock in each run of 40 to 75 s |
  | One half-minute part | 51 to 52 KB, delivered in 1.0 to 2.3 s |
  | Erasing 4 KB of flash | 11 to 15 ms; the microphone holds 40 ms. Seen only with the recorder at rest, when it makes the used places ready |
  | Internal RAM while it records | 74 KB free; the least ever, 39.8 KB, is from the connection, not from the recorder |
  | Room without internet, with one plugin installed | 60 minutes, as the screen says; not filled up on the board |
  | Power cut after a minute offline | both closed half-minutes were delivered when the internet came back |

- Hiss is not speech. An empty room comes out of the gadget's microphone at a steady level, and a model given only that made
  up words. The service now asks for something that stands out from the room before it sends sound to anybody.
- **Not yet:** the battery, the round board, and minutes of a long conversation between several people.
- A package installed during a recording may cost a moment of sound. With a plugin in the place of Home, the red mark is
  only on the lock screen.
