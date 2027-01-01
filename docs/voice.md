# Talking to the Assistant

**English** · [Português](voice.pt-BR.md)

Hold the screen, ask, let go: the answer comes back written, and spoken if you like. The gadget sends the voice to **your Pockon
service**, which writes down what you said and answers.

## Turning it on

In the dashboard, under **IA** (AI), add a model. That is all that is missing: who transcribes comes ready, on your own server, with
no key. The rest is optional, and each part has its own account, even when two are from the same provider:

| Part | What it does | Who can do it |
|---|---|---|
| **Modelo** (Model), required | thinks the answer | a Claude or ChatGPT plan ([AI plans](ai-plans.md)), Anthropic, OpenAI, Gemini, DeepSeek, OpenCode, OpenCode Go, Command Code, OpenRouter, Groq, Mistral, xAI, Kimi, Z.ai, a server of yours |
| **Transcrição** (Transcription), required, comes ready | turns what you say into text | your server (TinyASR or Parakeet), Gemini, OpenAI, ElevenLabs, Soniox, Groq, a server of yours |
| **Voz** (Voice), optional | reads the answer aloud | Gemini, OpenAI, ElevenLabs, Soniox, a server of yours |
| **Decisão** and **Busca** (Decision and Search), optional | judges what is safe; finds things on the web | see [the brain](brain.md#setting-it-up) |

Without a voice, the answer comes in writing. A key kept for the transcription can be used for the voice, and the other way round, without typing it
again. Saving a key tries it first and uses it at once. The models come from the provider's own
list, which can be searched; a name that is not there can be typed. Groq, Mistral, xAI, Kimi, Z.ai and a server of
yours have no usual model: pick one after adding the key. Anthropic starts with Claude Haiku 5.5, for a quick answer.

### On your own server

Two models transcribe with no key and at no cost, and the audio never leaves your server:

| | **Light: TinyASR** | **Precise: Parakeet** |
|---|---|---|
| Comes | installed, and in use from the start | with one tap in **IA › Transcrição**: 672 MB, kept in the `data` volume |
| Languages | English, Portuguese, Spanish, Italian, French, German | 25 European ones |
| Wrong words, in 71 sentences in Portuguese | 7.9% | 5.5% |
| Time for one sentence | about 0.4 s | about 2.5 s |
| Memory while it transcribes | about 80 MB | about 900 MB |

Nothing stays in memory between two talks: the program starts, writes and ends. Parakeet does one at a time, and the others wait. It asks for 1.5 GB
of memory free before it comes; a download that fell goes on from where it stopped, and each file is checked. It can be deleted from the same screen.
Neither knows the name "Pockon", and TinyASR may miss names and amounts. Measured on 2026-12-31 on a computer with 4 threads; a small server takes longer.

### With a key of yours

**Who hears you.** In **IA › Transcrição** the model that transcribes is picked from a list, like the one that thinks. By default: Gemini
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
- **A server of yours** is any with OpenAI's API: `/chat/completions` for the model, `/audio/transcriptions` for the
  transcription, with the model's name typed when adding it, and `/audio/speech` with `response_format: "pcm"` for the voice.

A key goes in and never comes out: the dashboard shows only its last four characters. The database keeps it encrypted
with a key made from `BETTER_AUTH_SECRET`. **If that secret changes, the keys have to be typed again.**

### Included for everyone

Whoever runs the server can leave the transcription, the voice, the decision and the search ready for who uses it: a family, a team. They
type no key, and the dashboard shows these under **Already included**. The only choice is the voice: a list of all those the provider
has, to search and to listen to before picking. It is all in the service's settings:

| Setting | What it is |
|---|---|
| `INCLUDED_SPEAK`, `INCLUDED_HEAR`, `INCLUDED_DECIDE`, `INCLUDED_SEARCH` | the provider: `soniox`, `gemini`, `openai`, `elevenlabs`, `custom`… `INCLUDED_HEAR=local` is this server's own transcription, and `INCLUDED_SEARCH=public` the public searches: neither needs a key. Empty: each person adds their own, as above |
| the same with `_KEY` | the key. When one provider hears and speaks, one of the two is enough |
| the same with `_MODEL`, `INCLUDED_SPEAK_VOICE` | another model, or another voice to start with |
| the same with `_URL` | the address, with `custom` |
| `INCLUDED_SPEAK_HOURS` | hours of voice for each account in a month. Empty or 0: no limit |

**Changing the provider** is changing these settings and starting the service again. The screen needs no change: it shows the voices of the new
one, which starts with its usual voice. The voice a person had picked waits, in case the first provider comes back. A wrong setting stops
the start with a sentence that says which.

Only the voice that is made counts for the month, from the 1st in UTC: hearing an answer again and listening to a voice in the list do not. An
answer that started aloud goes on to its end. After the limit the answers come in writing, and the gadget says why. The keys
stay in the server's settings: no answer of the service has them.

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

One request carries the whole talk, so the first sentence plays while the rest is still being written. The voice is asked
for one whole sentence at a time, so none loses its sense, and the next one is asked for once this one begins to
come (not on a server of one's own, which makes one at a time). With the real Soniox, on 2026-12-31, four answers of 12 to 17 seconds:

| | One after the other | The next one ahead |
|---|---|---|
| First sound after the answer starts to be written | 0.5 to 0.8 s | 0.5 to 0.9 s |
| A 16 s answer is all on the gadget's side in | 13 s | 8.7 s |
| Sent for each second of voice, words included | 2.7 KB | 2.7 KB |
| Answers without a break on a 3G network that stops for 0.5 to 2 s now and then (computed) | 58% | 90% |
| The same at 80 kbit/s, stopping for 0.8 to 3 s (computed) | 21% | 58% |

The last two lines pass the measured packets through a made-up network: no gadget was on a real one. Soniox can also take
the text as it is written, over one open connection. Tried ten times each way, its first sound came later: 0.84 s against
0.80 s with a fast model, and 1.48 s against 1.04 s with a slow one.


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

## Hearing it again

The voice of each whole sentence stays on the service for 7 days, compressed as the gadget got it. Hearing an answer, a
notice or a plugin's words again asks no provider for them: it costs nothing and starts at once. Stopped in the middle,
only the sentences not made yet are asked for.

- It is each account's own, at most 50 MB (about five hours); the oldest go first.
- Another voice, model or language makes it again.
- The words are not kept with it, only a digest of them.
- Erasing something said, a work, a note or a recording, or disconnecting a plugin, erases all the voice kept for that
  account: which sentences came from where is not known.

It is in the service's own database, so it is also in a backup of it.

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
