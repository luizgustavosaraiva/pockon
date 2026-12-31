# Talking to the Assistant

**English** · [Português](voice.pt-BR.md)

Hold the screen, ask, let go: the answer comes back written and spoken. The gadget sends the voice to **your Pockon
service**, which hears, answers and speaks with **your own keys**, from the providers you picked.

## Turning it on

In the dashboard, under **IA** (AI), add two accounts and press **Testar** (Test). Each account has its own key, even
when both are from the same provider:

| Account | What it does | Providers |
|---|---|---|
| **Modelo** (Model) | thinks the answer | Anthropic, OpenAI, Gemini, DeepSeek, OpenCode, OpenCode Go, Command Code, OpenRouter, Groq, Mistral, xAI, Kimi, Z.ai, a server of yours |
| **Voz** (Voice) | hears you and speaks the answer | Gemini, OpenAI, ElevenLabs, Soniox, Groq (hears only), a server of yours |

You can keep several accounts and pick which one answers, hears and speaks. The models come from the provider's own
list, which can be searched; a name that is not there can be typed. Groq, Mistral, xAI, Kimi, Z.ai and a server of
yours have no usual model: pick one after adding the key. Anthropic starts with Claude Haiku 5.5, for a quick answer. Two more kinds of
account, decision and search, are optional: see [the brain](brain.md#setting-it-up).

**Who hears you.** In **IA › Voz** the model that transcribes is picked from a list, like the one that thinks. By default: Gemini
`gemini-3.5-flash-lite`, OpenAI `gpt-transcribe`, ElevenLabs `scribe_v3`, Soniox `stt-async-v6`, Groq `whisper-large-v3-turbo`. Groq also has
`whisper-large-v3`, which errs less and costs more. It bills at least 10 seconds each time, and its voices speak only English and Arabic:
another account speaks the answer. Gemini, OpenAI, Soniox, Groq and a server of yours are told the name "Pockon", which used to come out as "Pokémon".

**Feeling.** With Soniox speaking, the Assistant may put a cue before some words, such as `[warm]` or `[sighs]`, and the voice
acts on it. The cues are from [a closed list](../service/server/src/voice/feeling.ts), one or two in an answer, only where the words
carry a feeling. They go to the voice alone: the screen, the conversation kept and the other voices never have them.

**Soniox** hears and speaks with one key, and reads times and money right in Portuguese. It starts with the voice Daniel; its whole
list is there to pick from. To hear, it takes a file: Pockon erases the file and its words there as soon as it has the answer.

**Effort.** Each model picked (who answers, who does the quick tasks and who does the long works) has its own effort, **Esforço**:
off, minimal, low, medium, high, extra high or maximum. The dashboard shows **only the levels that model has**, read as you
look: OpenCode, OpenCode Go, OpenRouter and Anthropic tell them in their own list of models; for the others it is
[models.dev](https://models.dev), the open catalogue OpenCode keeps, read once a day with nothing about the owner sent. When nobody
tells, the dashboard offers the common levels and says so. On **Automático** (automatic), Anthropic's models get little effort, DeepSeek does not
think first, and the others use the provider's default. More effort takes longer: the gadget only starts speaking after it.

- **OpenAI** answers through its Responses API, where its newer models use tools and effort together. Nothing of the talk is kept there
  (`store: false`).
- **OpenCode** uses the balance of the OpenCode Console. Its free models answer only inside OpenCode.
- **OpenCode Go** is the subscription, with an address and limits of its own: a Go key goes here, not in OpenCode. It is
  [made for coding agents](https://opencode.ai/docs/go/), and OpenCode watches for unusual use. Pockon says its own name there.
- **Command Code** needs a plan with access by API: its Go plan has none.
- **A server of yours** is any with OpenAI's API: `/chat/completions` for the model, `/audio/transcriptions` and
  `/audio/speech` with `response_format: "pcm"` for the voice.

A key goes in and never comes out: the dashboard shows only its last four characters. The database keeps it encrypted
with a key made from `BETTER_AUTH_SECRET`. **If that secret changes, the keys have to be typed again.**

## On the gadget

- **Hold the screen** in the Assistant. On a board with PLUS and BOOT, **hold BOOT** on any screen.
- **Let go** to send. **Slide the finger away** first, or press the other button, to cancel: nothing is sent.
- It listens for up to 60 seconds and counts the last 10.
- The answer scrolls along with the voice. Drag it to read at your own pace. Hold again to say more: it is
  [one conversation](brain.md) on all your gadgets, and it is kept.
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

`POST /api/device/talk`, with the gadget's token. `?voice=0` asks for an answer in writing only, and
`?hands=1` says that this gadget does [what the brain asks](brain.md#on-the-gadget). `POST /api/device/read?id=<notice>` sends
nothing up and brings the whole result of a work the same way, for the notices that say `whole`; `?turn=<id>` does it for an earlier
talk. `?steps=1` says that this gadget shows what is being done.

| Way | Format |
|---|---|
| Up, while the person speaks | `[length, 2 bytes][Opus packet of 20 ms]`, repeated |
| Down | `[kind, 1 byte][length, 2 bytes][content]`, repeated |

| Kind | Content |
|---|---|
| `h` | what was heard, or the title of what is read |
| `t` | a sentence of the answer |
| `d` | what is being done now, a tab, and in which service; only with `?steps=1` |
| `s` | the voice starts on sentence *n* (one byte, from 0) |
| `a` | an Opus packet of the voice, 40 ms |
| `v` | a line under the answer: why there is no voice (it goes on in writing), or where the rest is |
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

Every provider was tested against stand-ins that check each request and answer in its format. Only Soniox was also used with a real key,
from a computer (2026-12-31): the first sound came in 0.5 to 0.9 s, and what was said in 1.5 to 2.5 s. The real speech recognition and voice in the tests ran on a server of one's own.

## Trying it without a gadget

The [simulator](../sim/) uses the computer's microphone and speakers: hold the mouse on the Assistant's screen.
