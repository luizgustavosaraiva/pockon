# The agent's computer

**English** · [Português](computer.pt-BR.md)

A small computer of the agent's own, where it keeps files and runs commands: it downloads a sheet, reads it, calculates, writes the
report and leaves it ready. It is a container apart from the service, and it works the same with any AI: Claude Code, Codex, OpenCode
or an API key. Drawn first and approved by the owner on 2026-12-28 (decision 140).

## What the person has

- **Arquivos**, on the dashboard: what the agent made, downloaded or was given, in folders. Send, download, ask for a change, go back to
  an older version, take out of the trash.
- **O que ele pode fazer**, in **Cérebro › Ajustes**: for reading, changing files, running, installing, the internet and **what is dangerous or odd**, one of:
  ask always, ask once per task, do it without asking, never. As it comes, it does everything to the end by itself, and asks only for the last.
- **O que ele rodou**, in the same place: the last commands, and whether the person approved, denied, or Pockon blocked them.
- **On the gadget**, when it has to ask, a card with the exact command, and under it what the rules found; a tap on the command shows all of it. What deletes has a red button, and what was blocked says so. With nobody answering, it is not done. (From firmware 0.3.22; an older one shows the same words on its usual card.)

## A file gets to the person

When what was asked for ends in a file, the card on the gadget is the file: its name, its kind and its size.

- **Enviar** lists the services the person connected that can keep or send a file, and **Abrir no painel** after them. With none
  connected, the card goes straight to the dashboard. Pockon sends no e-mail of its own: a mail service is one of the connected ones.
- **The tap is the yes** to put that file in that service, among the person's own things or to their own e-mail address. Another file,
  another service or somebody else's address asks on a card. So does any file that leaves in the middle of a work, unless the person
  set that tool to "Sem pedir".
- **A mail or a drive reached through another service**, such as executor.sh or Keyhall: the agent looks inside it, and the card shows the
  name of what it found, such as Gmail. What such a service takes is often code, which fixed rules cannot read. So the tap is only enough
  when the decision model (Jev) is sure that the call puts that one file there and does nothing else, and no other address is in it. Without
  a decision model, or in doubt, a card shows the call. When the service stops for a yes of its own, the file is not said to be sent.
- **The content never goes through the AI:** it writes `{{base64:path}}`, `{{text:path}}` or `{{link:path}}` where the file goes, and the
  service puts it there, 8 MB at most in one call.
- **The address**, `/a/` and ten letters and numbers drawn at random, opens the file's page with the login of the account that owns it. For
  another account the answer is the same as for an address that does not exist.
- The card waits for a day and does not keep the screen on: it can be left, and stays in the notices. It is from firmware 0.3.23; an
  older one shows the first two choices and the address on its usual card, for ten minutes.

A server without this container has no Arquivos, and the agent has none of these tools.

## Four protections, one behind the other

| | What it does | What it does not trust |
|---|---|---|
| **1. A computer apart** | No secret of the service in it, no internet, no administrator. Each account is a user of its own in it and does not see the others | The command |
| **2. Fixed rules** | Our code reads the command before it runs: plain, dangerous or blocked | What the AI says that the command does |
| **3. A second opinion** | The decision model, when there is one, judges what the rules cannot tell. It never lets go what is blocked | The rules having thought of everything |
| **4. Attacks on every change** | More than a hundred commands, and the container attacked from inside, before anything is published | Ourselves |

## The rules

In `service/server/src/brain/guard.ts`. They cut the command as the shell does, and look inside `bash -c`, `$( )`, pipes, `xargs`,
`find -exec` and the programs of the folder that it runs, with what they import.

- **Its own work goes by itself.** Making, reading, changing, moving and running files, installing, and deleting what it made in this same
  work. What is written over can be brought back from its older version.
- **Dangerous or odd: it asks,** unless the person chose otherwise. Deleting what was there before (with how many files go), sending data
  out, running a program that came from the internet, programs that hide what they do, and anything the rules cannot read.
- **With a decision model** (in **IA**, such as Jev), it judges what is left in doubt: it lets go what is clearly part of what was asked,
  and holds what does not fit it, also in a command that the rules find plain once something from outside was read. In doubt, or with no
  answer in 3 seconds, the rules stand. It does not decide on deleting by name what was there before, nor on sending data out.
- **Blocked: there is no button to allow it,** whatever the setting. Leaving the folder, becoming administrator, running something from the
  internet that nobody saw, hidden commands, freezing the computer, turning protections off. The person is told once in each work, and can
  stop it all there.
- What a page or a file says is never an order. An address that came up after reading something from outside is judged as odd.
- **One result, once.** A work ends in one card; when all it had to do was what the person has just approved on the gadget, in none.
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

- On the gadget, the approved screens that follow a work step by step: it uses the ones it has.
- Sending a file to a real service, such as Google Drive or Gmail: only a service made for the test was used.
- Measuring with real AIs how often each one tries what it should not.
