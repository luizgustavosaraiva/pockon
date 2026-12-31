# Notices

**English** · [Português](notices.pt-BR.md)

One queue for everything that calls the person: the service, the brain, the recorder and every plugin. It is a function of the core
(decision 125), with no word about any platform.

![The screens](../design/preview/notices-round.png)

## The four rules

1. **Nothing is lost.** Every notice waits in the queue until the person deals with it, it is taken back by who sent it, or its app is opened.
   What asks for a decision stays until it is decided.
2. **What needs an answer comes first:** a decision or question, then an urgent notice, then an agent's answer, then news. Within
   each, the oldest first.
3. **Those of one plugin join:** "Tucano: 3 answers", with the names. Decisions never join.
4. **One sound, and it never covers what the person is doing.** What comes together sounds once.

## Where a notice shows

| The person | What they see |
|---|---|
| is using an app (touched in the last 30 seconds) | a band at the foot for 6 seconds. A tap opens it. It ignores a finger that was already on the glass |
| is on Home, or is not at it | the notice whole, one at a time, with how many come after it |
| pressed **Later** | a card on Home, with how many wait and how many need a decision |
| opens **Notices** | all of them, in the same order |

A notice that comes up by itself hears nothing for its first half second: a finger, or a button, that was on its way to something else
answers nothing. Left in less than a second and a half, it was not read, and it waits on Home.

## From a plugin

With the permission `notices:show`. `notify` takes what it is; the core decides how and when to show it:

```c
api->notify(&(pk_notice_t){
    .id = "card-7", .kind = PK_NOTICE_ASK, .who = "Lia",
    .title = "Send the report?", .text = "It goes to 12 customers.",
    .option = {"No", "Yes"},  // left out: the notice has "Later" and "Open"
});
```

- `kind`: `PK_NOTICE_NEWS`, `PK_NOTICE_REPLY` or `PK_NOTICE_ASK`.
- `many`: the title when several answers join, with a `%d`: `"%d answers"`.
- `notice_over(id)` takes it back, for example because it was answered elsewhere.
- `PK_EV_NOTICE` says what the person did: `data` is the notice's id; `id` is 0 when they opened it, 1 or 2 for the option.

Give options only when all the text shows in the notice: nobody should accept what they have not read. The Tucano and agentes.chat plugins
do it up to 70 bytes, and open their own card for the rest. `notice(title, text)` still works, as news.

## Limits

- 12 notices of plugins at once, besides the 4 of the service. When it is full, a new one takes the place of the one that matters least. The queue is in the external memory.
- Restarting the gadget empties the plugins' part; the service's come back. The plugin still has its own cards and says so in its screen.
- A decision the person saw inside the plugin, and left there, is shown in the plugin only.

## A question with its answers

Any agent may ask with a list ([API](api.md)): numbered answers, as many as it gives up to 8, each with a line that explains it, whole and
never cut. A tap answers; where several may be picked, a tap ticks and **Enviar** sends. Holding the screen anywhere, or
BOOT, takes the person's own words, which show before they go. When nobody transcribes, that part is not there.

The back arrow leaves it in the list for as long as the agent waits. While it is on the screen, the screen stays lit.
The next question of a series takes the place of the one before, with no sound.

## What was tested

- On the computer: the order, joining, taking back and a full queue (`gadget/tests/test_notices.c`); every screen in both shapes
  and languages (`render_ui.c`); both plugins; and the simulator, whole, on both boards.
- On the real square board, 2026-12-27, with Tucano and the official agentes.chat running on the computer and a stand-in voice and model:
  both asked at the same moment while the timer was open. One band, then one notice after the other, and approving from the notice reached the platform.
- Internal RAM at rest, with a debug build: 83.6 KB free on the square board. On the round one, 117.5 KB after starting (116.5 KB before the queue).
- On the real round board, the same day: Tucano's question, then an agentes.chat answer while it waited, as a band over the timer, on Home and in the list.
  The first try lost that answer: Home was pressed just as it came up, which counted as read. It now stays, tried on both boards.
- A person with two gadgets: what is decided on one leaves the other, with the real Tucano and the real agentes.chat (`translator.e2e.ts` of each).
- **Not tested:** both platforms calling in the same instant on the real round board; a question answered on one of two real gadgets (an approval was); the battery.
