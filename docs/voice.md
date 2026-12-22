# Talking to the Assistant

**English** · [Português](voice.pt-BR.md)

Hold the screen, ask, let go: the answer comes back written and spoken. The gadget sends the voice to **your Pockon
service**, which hears, answers and speaks with **your own key** from the provider you picked.

## Turning it on

In the dashboard, under **Voz** (Voice): pick a provider, paste its key, and press **Testar** (Test).

| Provider | Hears | Answers | Speaks |
|---|---|---|---|
| Gemini | yes | yes | yes |
| OpenAI | yes | yes | yes |
| ElevenLabs | yes | no | yes |
| A server of yours | yes | yes | yes |

One key can do everything, or each part can use another provider: Gemini to hear and answer, ElevenLabs to speak. "A
server of yours" is any with OpenAI's API (`/audio/transcriptions`, `/chat/completions`, `/audio/speech` with
`response_format: "pcm"`). You can also pick the model and the voice of each part.

A key goes in and never comes out: the dashboard shows only its last four characters. The database keeps it encrypted
with a key made from `BETTER_AUTH_SECRET`. **If that secret changes, the voice keys have to be typed again.**

## On the gadget

- **Hold the screen** in the Assistant. On a board with PLUS and BOOT, **hold BOOT** on any screen.
- **Let go** to send. **Slide the finger away** first, or press the other button, to cancel: nothing is sent.
- It listens for up to 60 seconds and counts the last 10.
- The answer scrolls along with the voice. Drag it to read at your own pace. Hold again to say more: the service
  remembers the last 10 minutes of the talk.
- Leaving the screen stops the voice. With the volume at zero the answer comes only in writing, and no voice is paid
  for.
- A notice that arrives during a talk waits for its end.

When something is missing the screen says what and how to solve it: no internet, no account, no key, no credit, a key
refused, nothing heard. If only the voice fails, the answer stays on the screen with the reason under it.

## The codec

**Opus, 24 kHz, mono, 24 kbit/s, end to end**: about 2.5 KB for each second. The Charm used the same codec and the
same bits, but at 16 kHz, which throws away everything above 8 kHz: that is what made it sound like a phone. At 24 kHz
the top of the voice comes through and the file is the same size.

13.2 seconds of speech, and how many dB each band is away from the original (lower is better):

| Codec | Size | 0–4 kHz | 4–7 kHz | 7–11 kHz |
|---|---|---|---|---|
| Opus 24k at 16 kHz (the Charm) | 32.3 KB | 1.5 | 4.1 | **20.3** |
| **Opus 24k at 24 kHz (Pockon)** | **31.9 KB** | 2.1 | 4.5 | **5.4** |
| Opus 16k at 24 kHz | 21.7 KB | | | 6.6 |
| Opus 32k at 24 kHz | 42.7 KB | | | 4.5 |
| AAC 24k | 34.5 KB | 3.1 | 6.2 | 9.6 |
| MP3 24k | 38.9 KB | 2.8 | 19.9 | 38.1 |
| Speex 16 kHz | 36 KB | 2.1 | 4.1 | 26.2 |
| ADPCM | 155 KB | | | |

Nothing outside Opus came close at this size. Run it again with [`bench/voice`](../bench/voice/). The voice is
compressed once, on the service, from what the provider sends at 24 kHz: no step in between resamples it.

## How it works

One request carries the whole talk, so the first sentence plays while the rest is still being written:

`POST /api/device/talk`, with the gadget's token. `?voice=0` asks for an answer in writing only.

| Way | Format |
|---|---|
| Up, while the person speaks | `[length, 2 bytes][Opus packet of 20 ms]`, repeated |
| Down | `[kind, 1 byte][length, 2 bytes][content]`, repeated |

| Kind | Content |
|---|---|
| `h` | what was heard |
| `t` | a sentence of the answer |
| `s` | the voice starts on sentence *n* (one byte, from 0) |
| `w` | an agent is still at work; the gadget goes on waiting |
| `a` | an Opus packet of the voice, 40 ms |
| `v` | why there is no voice; the answer goes on in writing |
| `f` | why it failed |
| `e` | the end; without it the answer was cut off |

Lengths are big endian. A gadget skips kinds it does not know. `voice` in the answer to `POST /api/device/status` says
whether the owner has everything set up, and `talks` in the request is what the gadget knows of it, so a change that it
missed is told at once.

In the core it is [`talk.c`](../gadget/src/talk.c): one task for the audio and one for the network, both made at the
first talk. Each board brings the microphone, the speaker and the connection
([`port.h`](../gadget/include/pockon/port.h)).

## Measured on the boards

Waveshare 1.54" and AMOLED 1.75C, 2026-12-21:

| | |
|---|---|
| Compressing 20 ms of voice | 10 to 12 ms of processor (Opus in **fixed point**; in floating point it took 30 ms and lost a third of the voice) |
| Playing 40 ms of voice | 6.7 ms |
| Free internal RAM, joined to the Wi-Fi | 89.0 KB and 117.9 KB (90.0 and 112.1 before the voice) |
| Free internal RAM during a talk over HTTPS | 70 KB and 95 KB at the lowest |
| Secure connection | 2.4 to 3.5 s the first time, while the person speaks; about 50 ms afterwards on a good network, from the kept TLS session |
| Microphone in a silent room | −62 dB |

Both boards played a sentence and heard themselves through the air: the text recognized was the same, word for word,
and the voice above 7 kHz was there, 23 dB or more over the noise.

Gemini, OpenAI and ElevenLabs were tested against stand-ins that check each request and answer in their formats, not
with real keys. The real speech recognition and voice in the tests ran on a server of one's own.

## An agent that answers

With [agentes.chat](agentes-chat.md) connected, an agent of yours can take the place of the text model. Hearing and
speaking stay with the providers above.

## Trying it without a gadget

The [simulator](../sim/) uses the computer's microphone and speakers: hold the mouse on the Assistant's screen.
