# The agent's computer

**English** · [Português](computer.pt-BR.md)

A small computer of the agent's own, where it keeps files and runs commands: it downloads a sheet, reads it, calculates, writes the
report and leaves it ready. It is a container apart from the service, and it works the same with any AI: Claude Code, Codex, OpenCode
or an API key. Drawn first and approved by the owner on 2026-12-28 (decision 140).

## What the person has

- **Arquivos**, on the dashboard: what the agent made, downloaded or was given, in folders. Send, download, ask for a change, go back to
  an older version, take out of the trash.
- **O que ele pode fazer**, in **Cérebro › Ajustes**: for reading, changing files, running, installing and the internet, one of: ask
  always, ask once per task, do it without asking, never.
- **O que ele rodou**, in the same place: the last commands, and whether the person approved, denied, or Pockon blocked them.
- **On the gadget**, a card with the exact command before it runs, and under it what the rules found; a tap on the command shows all of it. What deletes has a red button, and what was blocked says so. With nobody answering, it is not done. (From firmware 0.3.22; an older one shows the same words on its usual card.)

A server without this container has no Arquivos, and the agent has none of these tools.

## Four protections, one behind the other

| | What it does | What it does not trust |
|---|---|---|
| **1. A computer apart** | No secret of the service in it, no internet, no administrator. Each account is a user of its own in it and does not see the others | The command |
| **2. Fixed rules** | Our code reads the command before it runs: plain, dangerous or blocked | What the AI says that the command does |
| **3. A second opinion** | The decision model, when there is one, reads it too. It may only make it stricter | The rules having thought of everything |
| **4. Attacks on every change** | More than a hundred commands, and the container attacked from inside, before anything is published | Ourselves |

## The rules

In `service/server/src/brain/guard.ts`. They cut the command as the shell does, and look inside `bash -c`, `$( )`, pipes, `xargs`,
`find -exec` and the programs of the folder that it runs, with what they import.

- **Dangerous: always asks**, whatever the setting, and a routine never does it alone. Deleting (with how many files go), writing over,
  sending data out, programs that hide what they do, and anything the rules cannot read.
- **Blocked: there is no button to allow it.** Leaving the folder, becoming administrator, running something from the internet that
  nobody saw, hidden commands, freezing the computer, turning protections off. The person is told once in each work, and can stop it all there.
- A file the person sent is not changed without asking.
- What a page or a file says is never an order. An address that came up after reading something from outside is always asked.
- **A routine** runs alone what was approved, if the person says so after it worked: exactly that command, with that program and those
  sites. If a letter changes, it asks again.

A program can still hide what it does from someone who only reads it. That is why the first protection does not depend on the rules, and
why **everything is kept before each command**: what is changed or deleted comes back for 30 days.

## Inside

One image, `ghcr.io/luizgustavosaraiva/pockon-computer`, in two containers:

- **computer** (`computer.ts`) runs the commands and keeps the files. It is only on a network with no way out.
- **door** (`door.ts`) is the only way in and out. It passes the service's requests, with `COMPUTER_KEY`, and lets a command reach the
  approved sites with a pass that ends with the command: only HTTPS, never a private address.

It has bash, Python 3 (pandas, openpyxl, matplotlib, docx, pypdf, reportlab…), Node, git, curl, jq and poppler. `pip install` and `npm
install` work after a yes, and stay in the person's folder.

| Limit | How much |
|---|---|
| Files of an account | 1 GB (`ACCOUNT_MB`), and twice that of older versions and trash |
| One file | 100 MB |
| One command | 2 minutes, up to 10 when it asks; about 700 MB of memory for one program (`RUN_MB`; what Node reserves for its code and does not use is not counted); 200 processes |
| The container | 1 GB of memory, 1 processor, in `selfhost/compose.yml` |

At rest the two use about 70 MB of memory.

## Running it

`install.sh` already does it. By hand, copy the `computer` and `door` parts of [compose.yml](../service/selfhost/compose.yml), **with
their networks and limits**, and give the service the same `COMPUTER_KEY` (24
characters or more), as a variable or in the file `/run/secrets/computer_key`. It looks for the door at `http://pockon-door:4000`;
`COMPUTER_URL` says another address.

## Testing

```sh
cd service && docker build -t ghcr.io/luizgustavosaraiva/pockon-computer:latest computer
export COMPUTER_KEY=only-for-this-test-000000 COMPUTER_TEST=http://127.0.0.1:4400
PUBLIC_URL=x DB_PASSWORD=x BETTER_AUTH_SECRET=x SETUP_CODE=x \
  docker compose -p pockon-test -f selfhost/compose.yml -f computer/test.yml up -d --wait computer door
bun test computer/computer.test.ts                      # attacks it from inside
cd server && bun test test/computer.test.ts             # the cards, the yes and the no, with a stand-in for the AI
bun test test/guard.test.ts                             # the rules alone, against evals/commands.ts
```

The three run on every pull request. Found a command that gets past the rules? Add it to `evals/commands.ts` first.

## Not there yet

- On the gadget, the approved screens that follow a work step by step, show a file that is ready and tell what failed: it uses the cards it has.
- Opening a file on the phone from the gadget, with a QR code.
- Measuring with real AIs how often each one tries what it should not.
