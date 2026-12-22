# agentes.chat

**English** · [Português](agentes-chat.pt-BR.md)

> **Provisional.** This first connection lives inside the service, which the [plugin model](plugin-model.md) does not allow.
> It gives way to the agentes.chat plugin: see [Where we are](status.md).

Hold the gadget's screen, talk, and an agent of yours in [agentes.chat](https://agentes.chat) answers, in writing and
spoken. If it needs your approval for something, the question comes to the gadget.

## Setting it up

1. In the dashboard, set up **Voice** first: the service hears and speaks with your keys ([Voice](voice.md)). With an
   agent connected, the text model is not used.
2. In **agentes.chat**, press **Connect** and give your server's address. Your agentes.chat opens and asks what to give
   Pockon. To approve from the gadget, pick the widest access; with less, the gadget says to decide in agentes.chat.
3. Pick who answers: Pockon's own assistant or one of your agents.

Installing the plugin on the gadget ([by USB](plugins.md#installing), `plugins/agentes-chat`) adds the **Agents** app,
which shows who answers and changes it there. Talking to the agent works without it.

**Disconnect** in the dashboard ends the access in agentes.chat too.

## What to expect

- What you say reaches the agent as if you had written it in your direct conversation with it, and stays there.
- The agent's answer is waited for up to a minute on the screen. After that the gadget says it is still at work, and
  the answer arrives as a **notice** on the same gadget, for up to a day.
- An **approval** opens on the gadget that started the conversation, and only there. What is approved elsewhere in
  agentes.chat does not ring your gadget: it is a place to talk, not a mirror.
- An approval that does not fit whole on the screen is not offered there: the gadget says to read it in agentes.chat.
  Nobody approves what they could not read.
- An agent's question arrives as a notice. Hold to talk and answer it.
- Leaving the screen does not take back what was already sent.

## How it works

Pockon enters as an app of the person, through the MCP server that agentes.chat already has: nothing is installed or
changed there.

| Step | How |
|---|---|
| Login | OAuth 2.1 with PKCE and dynamic registration. The tokens stay in Pockon's database, encrypted with a key made from `BETTER_AUTH_SECRET` |
| Talking | `send_to_agent`, then `wait_for_reply` until the task ends |
| Approving | `read_approvals` for what is asked, `approvals` for the choice made on the gadget |
| Who answers | `list_agents` |

The code is in [`service/server/src/clients`](../service/server/src/clients). Pockon follows a task until it ends, also
after the service restarts.

The app on the gadget is a [plugin](plugins.md) in one [C file](../plugins/agentes-chat/main.c), 6.8 KB. It holds no
key: it [asks](core-api.md#talking-to-the-service) its other half on the service.

## Trying it without agentes.chat

[`test/fake-agentes.ts`](../service/server/test/fake-agentes.ts) stands in for it: login, agents, answers and approvals.
The service's tests and `sim/test.ts` use it, and so did the tests on the real boards. It was written from the source of
agentes.chat; the first login in a real one is still to be done.
