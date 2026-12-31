# The AI plans you already pay

**English** · [Português](ai-plans.pt-BR.md)

The Assistant can think with a **Claude** or **ChatGPT** plan instead of a paid-by-use key. In the dashboard, under **IA**, press
**Adicionar conta de modelo** and pick the plan. An API key still works, and you may have both.

| Plan | How you sign in | Who thinks |
|---|---|---|
| Claude (Pro, Max, Team) | Open Anthropic's page, sign in and paste in the dashboard the code it shows | Claude Code |
| ChatGPT (Plus, Pro, Business) | Copy the code of the dashboard, open OpenAI's page and type it there | Codex |

- **Voice is separate.** The plans neither hear nor speak. Your own server transcribes what you say, with no key; to hear the answers, add a
  voice ([Voice](voice.md#turning-it-on)).
- **A plan that comes in answers from then on.** Who answered before stays as the one for **Se o plano chegar ao limite** (if the plan
  reaches its limit). With nobody there, the gadget says until when to wait.
- **The use counts on your plan**, with its limits and its maker's rules.
- **If ChatGPT refuses the code**, allow signing in by code in ChatGPT › Settings › Security.

## How it works

The container brings the two programs as their makers publish them, with fixed versions checked by checksum. Pockon does not call the
AI with your sign-in: it starts the maker's program, gives it the question and reads the answer.

```mermaid
flowchart LR
  G[Gadget] --> S[Your Pockon service]
  S -->|question| P[Claude Code or Codex]
  P -->|your sign-in| M[Anthropic or OpenAI]
  P -->|asks for a tool| S
  P -->|answer| S --> G
```

- **Claude Code** runs once for each answer (`claude -p`, in JSON), with none of its own tools. It reaches the brain's over MCP, on the
  container's own address, with a word that stops working when the answer ends.
- **Codex** runs as `codex app-server`, one for each account, and leaves after 10 minutes unused. Each answer is a thread kept nowhere.
  Commands, files, web and other agents are off, and every permission it asks for is refused.
- **The brain is the same:** memory, routines, cards that ask for your yes, and the search are Pockon's, not the program's.

## Where the sign-in stays

Each account is a folder in `PLANS_DIR` (`/data/plans` in the container), which only the service's user opens. The maker's program
writes and reads it; Pockon never opens what is inside, and the programs get none of the server's secrets. Deleting the account in the
dashboard signs out and deletes the folder.

**`/data` must be a volume.** Without it, each update of the container asks you to sign in again. `install.sh` already makes one.

## What it costs the server

| | Claude Code | Codex |
|---|---|---|
| Memory while it answers | about 103 MB | about 290 MB |
| A short question with two tools | 1.7 to 2.8 s (Sonnet), 0.9 to 2.1 s (Haiku) | 1.9 to 4.6 s (GPT-6 Luna) |

Measured on a computer on 2026-12-28, few times each, with real accounts. Up to four answers go at once; the others wait. The image has
about 1.4 GB.

## Updating the programs

The versions and checksums are in `service/Dockerfile`. After changing them, run the tests and one real question with each plan: the
tests use programs that stand in for the real ones.
