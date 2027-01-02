# Where we are

**English** · [Português](status.pt-BR.md)

Read this first when coming back to the project, and update it in the same commit as the work. Last update: 2027-01-02.

## Now

- **How much of a plugin came, on its icon (decision 167, [Plugins](plugins.md#installing-from-the-dashboard)):** dark, with the percentage and a bar, in the three styles of the apps; and a gadget that restarts three times in the same install stops trying and says so. Not released. Tested in the firmware's core on both shapes, and in the simulator of the square and the round Waveshare against the real service. **Not tested:** an install from the dashboard on a board, and the Spotpear.
- **Fixed, not released: a gadget restarted when a signed plugin finished installing.** Every firmware up to 0.3.30 may do it. Checking the signature takes 2,372 bytes of stack, and it ran on the screen's task, which has 3,584 for everything: it overflowed and broke the locks beside it. The check now runs on the plugins' task, and the screen's has 1 KB more. On the round board, over the Wi-Fi and from a service on a computer: 0.3.30 restarted in 3 of 3 installs of Dice; with the check on the other task, 14 of Dice and 10 of Tucano went to the end. **Not tested:** the square board and the Spotpear.
- **The dashboards where the gadget was linked stay saved in it (decision 163, [Setup page](setup-page.md#the-dashboards-address)):** **Settings › Dashboard** lists up to 5, as the Wi-Fi does with networks. Going back to one asks for no code; a new one opens the QR code, or is typed on the round board. QR codes are pure black on white, and the Assistant asks only for what is missing. In firmware 0.3.29. Tested in the simulator against the real service on the three boards; an LCD-1.54 found by itself the dashboard it was linked to. The owner moved an LCD-1.54 between two dashboards by hand. It showed the one it was leaving as linked until the change was made; from firmware 0.3.30 on it says that it is connecting from the tap on, and no longer waits for the request that was out. That part was tested in the simulator only. **Not tested:** the round board.
- **Your own server transcribes, with no key (decision 162, [Voice](voice.md#turning-it-on)):** a new service needs only a model. TinyASR comes in the image; Parakeet is downloaded with one tap; transcription and voice are apart in **IA**, and the voice is optional. The accounts there were go on hearing and speaking. Tested with the suites, and in the real image on a computer: both models transcribed, and Parakeet was downloaded for real. On arm64 both programs ran only emulated. The owner talked to it from an LCD-1.54, with the service on a server of 6 cores: understood well, and fast. Firmware 0.3.29 asks only for what is missing.
- **The first start of a service on the internet:** no errors in the log any more. The tables are made before the login's library reads them, and an address that cannot be one of the dashboard's files is not looked for on the disk (robots try exploits for other programs minutes after a new address gets its certificate). The first account's code has 16 characters in place of 8, and with https the browser is told to use nothing else. Tested by starting the service on an empty database, before and after, and with odd addresses.
- **New license (decision 161, [Licensing](../LICENSING.md)):** the AGPL-3.0 for the firmware, the service and the dashboard, Apache-2.0 for the plugin kit, and a [CLA](../CLA.md) that a workflow asks for on a pull request. The check is tested with made-up pull requests only. The record is [#125](https://github.com/luizgustavosaraiva/pockon/issues/125). Since 2026-12-02 GitHub blocks `pull_request_target` in public repositories: an Actions policy of this one allows it for `cla.yml` only (**Settings › Actions › Policies**). **Still to do:** a first real acceptance, and then making `CLA` a required check. No lawyer has read the texts.
- **The dashboard's texts in French (issue #108):** every text of its catalog. File sizes, quotation marks and questions with a name now come from the catalogs, and percentages from `Intl`, so a language can space them its own way. English and Portuguese texts read as before; the language choice shows French as its third option, and wraps on a narrow phone. The browser's language is enough to open it in French. Tested with the dashboard's suite and by looking at the built pages in French, wide and at the width of a phone, with made-up data. **Not tested:** against a real service.
- **The service speaks French (issue #108, [Languages](languages.md#service-requests)):** its 210 texts, the sentences written in the code, dates and hours. The letters that came with French reach only a gadget that shows French; the others get plain ones. What a plugin sends to its own screen goes as it came. A long text ends between two letters, by the bytes that the gadget keeps. English and Portuguese stay as they were, but for signs that were dropped and now arrive in plain letters (œ and æ, spaces and hyphens that do not break, «», €, −, ² and ³), names, which lose those seven letters too (`Noël` → `Noel`), the names of the Claude and ChatGPT plans, now in the language of the message, and Claude Code's commands of more than 511 bytes, now decided on the computer. Only in the service, tested with its suite. **Not tested:** a board, a real AI, and the agent's computer in French.
- **The gadget's texts in French (issue #108):** its texts, the letters the fonts missed and its setup page. English and Portuguese look as before; the Language screen shows French as its third row by itself. Tested by drawing every screen in French on both shapes, and by building the firmware of `waveshare-154` and `waveshare-amoled-175c`: 48 KB more of flash on the second, the same internal RAM. In firmware 0.3.29, and seen on an LCD-1.54. **Not tested:** the round board.
- **Fixed on 2026-12-31: building the service gave up when a download fell.** The live service missed two deploys (#112 and #114) because the server lost its connection while getting the programs of the AI plans. Now `service/get.sh` goes on from where it stopped and still checks each file's checksum. Tested with a server that drops the line six times, and by building the image.
- **Soniox hears and speaks, with feeling (decision 160, [Voice](voice.md#turning-it-on)):** a voice account in **AI**, starting with the voice Daniel. The cues for the voice never reach the screen nor what is kept. Only in the service. Tested with its suite and with the real Soniox from a computer, hearing, speaking and erasing; one real model used the cues well in six questions. **Not heard on a board yet.**
- **The next sentence's voice is made ahead (decision 164, [Voice](voice.md#how-it-works)):** on a network that stops now and then the gadget holds more voice. Only in the service, so no gadget needs a new version. Tested with its suite and with the real Soniox from a computer; the weak networks were computed. **Not heard on a board over 3G or 4G yet.**
- **Hearing it again asks no provider (decision 165, [Voice](voice.md#hearing-it-again)):** each sentence's voice stays for 7 days. Only in the service, so no gadget needs a new version. Tested with its suite, on the three simulated boards and with the real Soniox from a computer. **Not heard on a board yet.**
- **The server may include the voice and the rest (decision 166, [Voice](voice.md#included-for-everyone)):** the AI page shows **Already included**, with every voice of the provider to search, listen to and pick, and how much of the month's voice is gone. Another provider is another setting, with no change in the screen. Tested with its suite, where the provider changes from Soniox to Gemini and back with stand-ins, and with the real Soniox on a computer: the 200 voices, and one listened to. **Not tested:** a talk on a board with what is included, and a second real provider.
- **Ready for community languages (decision 159):** the tools take a language that is not whole and use English for the rest, and the service no longer writes Portuguese to a gadget in a third language. Tested with a partial French file. French itself comes from the community (issue #108). The Language screen is a list like the others, with a globe for a title on the first start (approved on 2026-12-31): checked in the screen tests with two, three and five languages, and with two on the LCD-1.54. The globe of the first start was not seen on a board. The dashboard takes incomplete languages too.
- **Issues follow a form, and GitHub checks it (decision 158):** new forms for a language and for an improvement, a bug form that asks for the board and the version, and an Action that answers what is right and what is missing (`tools/issue_check.py`). The check has tests; the Action has not answered a real issue yet.
- **Easier to run at home (decision 157, [Self-hosting](self-hosting.md)):** the commands of Docker Compose alone, PowerShell included; the installer offers to install Docker on Linux, says how to fix a Docker that is off or closed to the user, takes another port, and inside WSL gives the address of Windows, where before it gave one that no gadget reached. Run from zero on Linux on 2026-12-30, by both ways, with the published images: account, login, a copy of everything, all of it erased and brought back. **Not tested:** a real Windows, a real Mac, arm64, and the installer putting Docker on a clean machine.
- **English site.** The English pages use their own stills, dashboard capture, share image and manifest. Checked the static build and the local sharing image. No deployment or live social preview tested.
- **Dashboard languages (decision 156).** Switch at sign-in, from the user menu or in My account. Checked in local Chromium on desktop and phone layouts with a disposable account. No physical phone tested.
- **Service languages (decision 156).** The API uses the request or gadget language and stores a dashboard preference. Checked with PostgreSQL 18, including concurrent requests in both languages. No physical boards or live provider accounts tested.
- **One file to paste in Dokploy, Coolify or Portainer (decision 154, [Self-hosting](self-hosting.md)):** it asks only for the address. Run from zero with Docker on a computer, with images built from this code: the account made with the code from the log, everything recreated and kept, and the agent's commands cannot read the key. On Dokploy, with a domain and HTTPS, it went up by itself on 2026-12-29 and showed a fault: in the network that Dokploy shares between apps, the service found the agent's computer of another Pockon, which refused its key. Now the names inside end in the project's; the same copy was updated with that and worked, with its account kept and its own computer, and then was removed. **Not tested:** Coolify, Portainer and arm64.
- **Services ready to connect (decision 153, [Services](brain.md#services)):** 18 services with one button, a window that says what to ask for after, and a search that goes on in the public list. Pockon's own service reached the login of all 18 on 2026-12-29; Airtable, Atlassian and others then showed their check against robots, and only Linear's page was opened in a real browser. **Not tested:** permitting to the end in any of them, and a real action.
- **Webhooks (decision 152, [Webhooks](webhooks.md)):** an address for each system, which posts what it already sends; the person picks the fields of the notice in the dashboard, and may have it tell only for one value. Only in the service. Tested with the service's suite and in a real Chromium on the real service, with requests made by hand. On 2026-12-29 the owner tried it and it worked. **Not tested:** Safari and Firefox.
- **Questions of agents, answered on the gadget (decision 151, firmware 0.3.26, [Notices](notices.md#a-question-with-its-answers)):** a list of up to 8 answers, one or several to pick, or the person's own words by voice. For any agent by MCP or the API, and for Claude Code's own questions by its hook. What is decided at the computer leaves the gadget. Tested on the simulator of the three boards, with a stand-in for the voice; and with the real Claude Code 2.1.358 asking on the simulated gadget (a tap, the voice, and an answer at the computer, which took the card off), its model a stand-in. On 2026-12-29 the owner answered two on the round board, by touch. **Not tested:** answering by voice on a board, and Codex, Antigravity and OpenCode asking through it.
- **Connecting Orca and T3 Code from the dashboard, fixed on 2026-12-29 (decision 155, Orca 0.1.2, T3 Code 0.1.3):** the owner could connect neither. Orca's relay is now at an address that the package did not name, and T3 Code may give only a code, with no link. Now the dashboard takes both, says why when it does not connect, and asks for the address only when it is missing. T3 Code's translator passed its 11 tests on 0.1.18 and on the 0.1.17 nightly that the owner uses; Orca's reaches the real relay, which refused a made-up invite as it should. **Not tested:** a pairing to the end through Orca Relay and T3 Connect, which takes the owner's account.
- **The Assistant shows that it works (decision 150, firmware 0.3.25, [On the gadget](brain.md#on-the-gadget)):** each step and its service, the answer in the same screen, the last ten talks one drag away, a screen that stays lit while something goes on, and no question for a call that only reads. Tested with stand-ins for the AI and the services, and on the simulator of the three boards. On the owner's boards the last ten talks were too slow to use; 0.3.27 fixes how they are drawn ([Memory](memory.md#the-rules)), measured on the computer: 285 thousand letters looked up for a picture became 3 thousand. **Not tested:** that fix on a board, a real AI writing the steps, and a real decision model judging calls such as Cloudflare's. The four plugins say when somebody works in them (Tucano 0.3.2, agentes.chat 0.6.2, Orca 0.1.1, T3 Code 0.1.2) and need firmware 0.3.25; tested in the firmware's core on both screens.
- **A finished file also goes to a mail or a drive that is inside another service (2026-12-29, [A file gets to the person](computer.md#a-file-gets-to-the-person)):** with executor.sh or Keyhall connected, the card can show Gmail or Drive by name. Only in the service. Tested with stand-ins for the AI, the decision model and the service, on the real computer of the agent. **Not tested:** the real executor.sh and Keyhall, and whether a real AI finds what is inside them.
- **Two to three times the fast memory free (decision 149, firmware 0.3.24, [Memory](memory.md)):** 220 KiB on the square board (it was 70) and 188 on the round one (98), at the same speed, with rules and two checks for whatever comes next. Measured on both boards with real accounts. On the square board: a talk, a recording, the Wi-Fi setup opening, a whole update over the internet and a new version that keeps itself. **Not tested:** installing a plugin and dozing on the battery with it, and the Spotpear, which only had its build and the simulator.
- **Fixed in the service on 2026-12-29:** one refusal from a platform connected by a key, such as Tucano, ended the connection for good, and the person had to remove it and connect again, as the owner did that day. Now it is only over when refused for more than a minute, at least three times and with no good answer between, and the log says it. Tested with a stand-in; why Tucano refused is not known.
- **The T3 Code plugin (0.1.1, decisions 145 and 148, `plugins/t3code`):** the projects and what each thread is doing; approving or declining a command after reading all of it; answering by touch or by voice; reading the plan and having it built; speaking to a thread, stopping it, trying again and starting another. Its translator passed 11 tests on a real T3 Code 0.1.18, with a stand-in for the AI model. The screens run in the firmware's core, on both shapes and in both languages, with 128 KB at most. **Not tested:** the T3 Connect address, which asks for an account; a real AI; and no board.
- **A finished file gets to the person (decision 147, [A file gets to the person](computer.md#a-file-gets-to-the-person), firmware 0.3.23):** the card lists the services they connected and the dashboard; the address opens only with their login. Tested with the real containers, a service made for the test and a stand-in for the AI, and on the simulator of the three boards. **Not tested:** a real service such as Google Drive or Gmail, a real AI, and no board.
- **The Orca plugin (0.1.0, decision 143, `plugins/orca`):** who works, who is done and who waits; allowing or denying a command after reading all of it; answering by touch or by voice; speaking to an agent, stopping it and starting a task; and the bots, each with its mascot. Its translator passed 9 tests on a real Orca 1.4.326 with the real Claude Code, only the AI model being a stand-in, and 5 through the relay, with Orca's runtime and the stand-in relay of Orca's own tests. The screens run on the firmware's core, in both shapes and both languages, with 628 KB at most. **Not tested:** the real Orca Relay, which takes an account; a real AI; and no board.
- **Translators can speak with a platform that encrypts end to end (decision 142, [A pairing](translators.md#a-pairing)):** WebSockets, encryption, a connection made from a pasted code and the other addresses that a package names, in the service. Tested with a platform made for the test and against Node's own encryption. It is the ground for Orca and T3 Code: Orca uses it now. Since decision 144 a translator can also sign, for a login that renews only with a key; tested against Node's own verification and, in the T3 Code plugin, against a real T3 Code 0.1.18.
- **The agent has a computer of its own (decision 140, [The agent's computer](computer.md)):** files on the dashboard, commands with a card before, fixed rules, the trash and older versions. The real containers were attacked from inside and used from the service, with a stand-in for the AI. **The owner tried it with a real AI on a real gadget on 2026-12-28:** it worked, and asked far too much. Now it goes to the end by itself and asks only for what is dangerous or odd (decision 141), tested with stand-ins for the AI and for the decision model, not yet with real ones; the cards for a command, for deleting and for what was blocked are in firmware 0.3.22, tried on the simulator of the three boards; those for a work step by step are missing.
- **The assistant takes things to their end and offers the next step (decision 139, [The brain](brain.md#taking-things-to-their-end)):** in the service, nothing to install on the gadget. Tested with a stand-in for the AI. **Not tried with a real AI:** whether it offers at the right moments is what the 11 new cases measure, and they need a key.
- **A third board, the Spotpear ESP32-S3-AI-1.54-MUMA (firmware 0.3.21):** its own board file, with one codec for the speaker and the microphone, touch on its own bus and only BOOT as a button. It started on a real board, with 88 KB of free internal RAM, and its screens were driven by cable. The owner used it on 2026-12-28: screen, touch, brightness, speaker, volume and microphone work. **Not tested yet:** battery, turning off, and updating by Wi-Fi. It is not on pockon.com until it has its picture.
- **The gadget is linked like a TV (decision 138, firmware 0.3.20):** no dashboard comes in the firmware; the phone gives the Wi-Fi and the address, and a QR code with six numbers links it. The [page that teaches how to make a dashboard](https://pockon.com/en/dashboard) is where the gadget sends who has none. Tested in the simulator of both screens, with the real service, also that a gadget from before stays on its dashboard, and the phone's page in tests. The owner used it on 2026-12-28 and it worked. **Not tested:** with a real phone's camera, and the gadget's page saving only the address (that part was only compiled).
- **Fixed in the service on 2026-12-28:** leaving the Dashboard screen and coming back left the gadget without a code for up to 9 minutes. Now it gets a new one each time it asks, also with the firmware already installed.
- **The Assistant thinks with a Claude or ChatGPT plan (decision 137, [AI plans](ai-plans.md)):** in the service and the dashboard, nothing to install on the gadget. The bridge answered with the real Claude Code and Codex and real accounts, using tools, on a computer. In the container both programs gave a real sign-in link and code. The whole sign-in and the limit were tested with stand-ins. The owner signed in from the dashboard in production and it worked (2026-12-28). **Not yet tried:** a plan really at its limit, the arm64 image, and a talk by voice on a gadget.
- **pockon.com says where to buy (2026-12-28):** each board has an AliExpress listing the owner chose, which option to take there, and its maker and model to search. The square one is sold there with and without touch, and only the touch one works. The round listing does not name the maker: size, resolution and aluminum case match. Neither was bought to check. Claude and ChatGPT plans show as working.
- **[pockon.com](https://pockon.com) is live (2026-12-28, decision 136):** the presentation, the boards and the installer in the browser, in Portuguese and English, with firmware 0.3.19 inside. Seen in a real browser at computer and phone widths. **The installer has never written a real board**, and its page says so. After each firmware release, run `site/deploy.sh`.
- **pockon.com/links (2026-12-28):** where to buy the boards Pockon runs on and nine other devices, from `site/links.ts`. The links are the owner's at AliExpress and pay a commission, which the page says. The boards on the home page use the same links.
- **An answer from Tucano comes only on the gadget that asked (Tucano 0.3.1, decision 135):** two gadgets with a connection each to the same account both answered. Tested with a real Tucano 0.9.1, a stand-in for the AI and two gadgets played by the test. Not on the boards. The fix is in the translator: nothing to install on the gadget.
- **What an agent of Tucano is doing shows on the gadget (Tucano 0.3.1):** the screen could show it since the first version, but nothing sent it, so it only said "Thinking…". Now each step comes in Tucano's own words, at most one every second and a half. Tested with a real Tucano 0.9.1 and a stand-in for the AI. Not on the boards. Nothing to install on the gadget.
- **The assistant's routines, lists and notes, and "My day" on the gadget (decision 132, [The brain](brain.md#routines-lists-and-notes)):** in the service and in firmware 0.3.19. Tested on the computer and end to end on the simulator of both screens, with stand-ins for the AI. Not on a board, nor with a real AI. The dashboard makes and changes a routine with days and times, and has the lists and the notes.
- **A Wi-Fi with no internet says so (decision 133), and a tap is told at once (decision 134):** in firmware 0.3.19. Tested on the simulator of both screens; how the board finds that there is no internet was only compiled.
- **The assistant searches the internet with no key (decision 131).** Tried against the real Parallel and Firecrawl; Exa only at its limit. Not yet tried from the server, nor by voice on a gadget.
- **Fixed in the service on 2026-12-28:** a plugin updated on the gadget could speak with the translator of the version before for up to 6 hours, seen by the owner as Tucano 0.3.0's menu failing. The translator now follows the store at each look, every 10 minutes.
- **Tucano's menu on the gadget (Tucano 0.3.0, decision 130):** what waits for the person, talks and channels to read and speak in, routines to turn on, off or run now, and the day, where what failed goes on. Its translator was tested with a real Tucano 0.9.1 and a stand-in for the AI, its screens on the simulator of both screens. Not on a board. Lists show up to 24 rows. A list no longer opens scrolled after a screen that went to its end; that fix is in firmware 0.3.18.
- **Connecting Tucano with only its link (decision 130):** the dashboard asks for the link that the app copies, or opens the Pro address from its name, and the plugin's page says how, step by step. Seen in a real browser with stand-in data.
- **Every answer is heard (firmware 0.3.17, Tucano 0.2.6, agentes.chat 0.6.1, decision 129):** the light going off left the plugin under the lock screen, and what came then was refused its voice and its sound. Now it comes back lit. An answer that waits for another one's voice is said after it, and one whose voice does not come rings. Plugin API 0.12. Reproduced first, then right, on the simulator of both screens. Not on a board yet.
- **At the computer, quiet (Tucano 0.2.6):** what the person reads in the app within two minutes of writing there does not call them on the gadget; a question or an approval still open after that does. With the page left open and nobody there, an answer that comes within those two minutes is not told.

- **Released:** firmware 0.3.30, for the two Waveshare boards and the Spotpear, with voice, plugins, what a platform sends to them, and the brain on the gadget. Each gadget updates
  only when its owner says so.
- **One queue for the notices, 2026-12-27** (decision 125, [Notices](notices.md)): with several plugins calling at once, no notice is lost
  any more. Plugin API 0.11. Tucano 0.2.0 and agentes.chat 0.6.0 use the queue, and need firmware 0.3.16. Tested on the computer, on the
  simulator of both screens and on the square board, with the two plugins calling together; on the round one, one after the other. What is decided on one gadget now leaves
  the person's others. Not tested: the same instant on the round board, and a question answered on one of two real gadgets (an approval was).
- **Tucano 0.2.3 (2026-12-27):** what an agent answers, asks or proposes goes only to the gadget where the person spoke, not to all of theirs. Measured on the real square in production, from letting go of the screen: heard in 0.7 to 1.3 s, sent in 1.1 to 1.8 s, 10 to 15 s in Tucano and its AI (once over 20 s), and the voice 0.4 to 1.9 s after that. Tucano starts an OpenCode server for each message: 2 s of it here, with no AI.
- **From the box to a talk (2026-12-27):** [one guide](getting-started.md), a dashboard installed with one command, its image for amd64 and arm64, and a full firmware image for a new board from 0.3.16 on. The installer was run on a computer, at home and again over itself; not yet on a server with a domain, nor a new board flashed from the browser. The service did not start with an address of a local network; it does now.
- **What Tucano tells a phone (Tucano 0.2.5, decision 128):** answers, questions, approvals, routines and other news of talks that were never on the gadget. Tested with a real Tucano 0.9.1 and a stand-in for the AI and the gadget, and the screen on the simulator. Not on a board. What Tucano says while Pockon's service is down is not told later, but for the result of a routine.
- **The store takes any version (2026-12-27, decision 127):** Tucano 0.2.4 and agentes.chat 0.6.0 go in it as they are.
- **A connection for each gadget (Tucano 0.2.4, approved by the owner on 2026-12-27):** each gadget may have an account of its own on a platform (decision 126). Tested with a real Tucano, with two people of one team and a gadget each, talking to the same agent at once. Not tested on two real gadgets.
- **Errors in words behind Cloudflare (2026-12-27):** the service answered 502 when a platform, an AI or a service did not, and Cloudflare puts a page of its own in the place of a 502 or a 504, so the dashboard showed only the number, seen with a wrong Tucano code. It answers 424 now, with the reason. Tucano 0.2.2 says the whole way to the pairing code: Settings, Workspace, People.
- **Out on 2026-12-27:** firmware 0.3.16, and Tucano 0.2.0 (0.2.1 since the same day) and agentes.chat 0.6.0 in the repository. Both real boards took the published 0.3.16 over the
  air (13 to 30 s of download) and kept it, with 95.5 KB (square) and 124 KB (round) of internal RAM free once on the Wi-Fi.
- **The store looks like a store, 2026-12-27** (decision 124): a highlight, plugins by what they are for, a search, a page for each one and
  what the person has, as the owner approved. Each plugin brings its own words and pictures inside its package; the gadget gets only its own
  part. Seen in a real browser, on a computer's and a phone's width, with four plugins and pretend gadgets. Dice 1.1.1 and Level 1.0.1
  bring theirs; Tucano and agentes.chat have theirs ready for when they join the store.
- **0.3.15 tried by the owner on the square board, 2026-12-27:** "it worked very well".
- **In 0.3.15:** plugin API 0.10 (decision 122): a plugin says which rows changed, and only those are drawn. It is what the agentes.chat
  plugin 0.5.0 and the Tucano plugin 0.1.0 need; both are in the repository's releases, not in the store yet. The square board, with the same
  code: 88 KB of internal memory free after starting, 78 KB with Tucano open. The round one only ran an earlier build of it.
- **Fixed in the service on 2026-12-26:** the end of a recording that arrived while its last part was looked at was missed, and the minutes
  started up to 10 seconds later.
- **In 0.3.14:** holding the screen to speak while the agent's voice still plays no longer leaves "Release to send" stuck.
- **Recording with minutes, in 0.3.13** ([Recorder](recorder.md), decisions 118 and 119): in the core and in the dashboard's
  **Gravações**, approved by the owner on 2026-12-25. Tested on the computer, in the simulator of both screens, and on the square board with real accounts:
  no sound lost, a power cut survived ([measures](recorder.md#what-was-tested)). The board showed three defects, fixed: listening to the minutes could fail
  right after a recording was sent, an empty room became made-up words, and after a restart the recorder said for up to half a minute that the service was old.
  Not measured: the battery and the round board.
- **Fixed, in 0.3.10:** the Wi-Fi setup page was very slow and could never list the networks. The owner's report, reproduced and measured on the round
  board ([Setup page](setup-page.md#what-makes-it-quick), decision 113): 0.02 s for the page now. The owner tried it with a real phone on the round board: the page opens and works. Not tried on the square board.
- **In 0.3.11:** a Wi-Fi network added on the round gadget itself, with a keyboard; drawn first and approved by the owner on 2026-12-25
  ([Setup page](setup-page.md#on-the-gadget-itself), decision 114). The square one keeps the phone. The owner typed a real password on the round board and it joined.
  The mark of "Look again" was redrawn after that test, in 0.3.12.
- **A voice for each agent, in 0.3.12** (decision 115): in the plugin's settings on the dashboard, for any plugin where more than one
  speaks. It needs firmware with API 0.9 and the agentes.chat plugin 0.3.3. Tested with stand-ins for the voices; not on a board yet.
- **"Call me on the gadget", in the agentes.chat module:** the person asks an agent in their own words, and what it says and asks in their direct
  messages also goes to their gadgets, until they write to it in the app or ask it to stop. Nothing changed in the plugin or the firmware. Tested end to
  end on the round simulator with a stand-in model; not on a board yet. What it asks in channels goes too, never what is said there.
- **In the agentes.chat plugin 0.4.0** (decisions 116 and 117): the last conversation with each agent, with a tap on it, and votes, events, missions,
  teams and settings decided on the gadget. It works with firmware 0.3.12 and needs the new module in agentes.chat. Tested on the
  computer on both screens; on the round one also end to end with a real agentes.chat and a stand-in model (last conversation, event, vote and
  setting; missions and teams only in the tests of the module and the plugin). Not on a board yet.
- **The owner's order for what is left of the Charm, 2026-12-25:** "call me on the gadget", the last conversation with each agent, votes, missions and
  events, and the recording with minutes, which belongs to the core. The call without holding the screen comes later.
- **In 0.3.7:** plugin API 0.6 (#24): a plugin draws its own pictures, takes what the person says, speaks, and opens its
  screen for an event. The agentes.chat plugin needs it. On the square board, with the plugin open and made-up agents, a
  picture takes 5 to 16 ms to make. Not on a real round board yet.
- **In 0.3.9:** swiping between the pages of a plugin moves only what is on them, and on the round board twice as many pictures a second;
  an agent at rest costs about half the work ([Benchmarks](benchmarks.md#a-plugin-that-moves-on-the-round-board), decisions 110 and 111). It
  comes with the agentes.chat plugin 0.3.1, which needs 0.3.9 (API 0.8). Measured on the owner's round board; not on the square one. The battery was not measured.
- **Fixed, in the agentes.chat plugin 0.3.1:** opened before the Wi-Fi had joined, it stayed with only the last agent. It now asks for the list again. And "Lodi answered" no longer
  covers Lodi's own card and words.
- **Fixed, in the agentes.chat plugin 0.3.2:** going from an agent to another left the screen black for an instant and the agent blinked in. Seen by
  the owner on a real board; the plugin threw its picture away as it arrived. A test now looks for black at every moment of a swipe. The fix is not on a real board yet.
- **The dashboard says where a plugin already is** and offers only what is left to do (decision 112). Tested in a simulated browser.
- **The owner's second test, 2026-12-24:** 0.3.8 with the plugin 0.3.0, on both boards: everything worked, the way out of "Thinking"
  included, which also stopped the agent in agentes.chat. What was wrong: the slow swipe and the store offering what was installed.
- **In 0.3.8:** plugin API 0.7 (decisions 106 to 109): a plugin's icon is a picture, and it brings its own sounds. The agentes.chat
  plugin 0.3.0 uses both, has a way out of "Thinking", follows an agent's new look by itself and has no thumbs. Tested on the
  computer, on both screen sizes, also with a real agentes.chat (only the models were stand-ins); not on a real board yet.
- **The owner's first real test, 2026-12-24:** on both boards, with their account, a real voice and a real model on the test
  instance. Talking, the voices, the animations and approving a new agent worked. Cards did not come up: the gadget had the
  plugin 0.1.0, which has no cards.
- **Settings of a plugin:** a gear in the dashboard opens them, with the server it talks to and the account (decision 104). Tried
  in a real browser with the agentes.chat plugin and a server on the internet, up to that server's login page. Not tried:
  the login to the end.
- **In 0.3.6:** a long question no longer runs over what is under it on the talk screen: it stops at its last
  line with "…". Seen in the simulator of both boards, not yet on a real one.
- **On `main` since 2026-12-22:** the voice and plugins loaded by the firmware (#1, with #2), the plugin base (#4), the dashboard
  with a menu (#5) and the store with plugins by a link (#6). #3 was closed: it put agentes.chat inside the service.
- **The store is live:** GitHub built, signed and published Dice and Level on the first merge, and production reads both.
- **Current work:** [the brain](brain.md), Pockon's own agent (decisions 81 to 95). The service and the dashboard's **Cérebro** (Brain) are
  live since #14, and its part on the gadget since #15: timer, volume, brightness and apps by voice, works on the screen with a button to stop
  them, results read aloud, silent cards. Tried on the real square board with a service at home and stand-ins for the models: the
  gadget confirmed each order in 28 to 75 ms, and a stop reached the service in 0.4 s. At rest it keeps 78.7 KB free (78.9 in 0.3.4).
  Not tried: a real key, the cases for real models, the round board (only in the simulator), and orders over https from production.
- **Services for the brain** ([Services](brain.md#services), its fourth and last stage): the owner connects an MCP server by name or address, each
  action has a rule, and what changes something outside asks for a yes on the gadget or in the dashboard. Tested against a stand-in, and in a
  real browser. Two real public servers connected and listed their actions. The card was tried on the real
  square board, with a service at home and stand-ins: it showed some 2 s after the request, a yes was carried out in 0.3 s, a no sent nothing, and
  stopping on the dashboard took the card away in 0.3 to 1.3 s. Not tried: a real login to the end, a real action, the card on the real round board.
- **Fixed, in the agentes.chat plugin 0.2.0 and firmware 0.3.8:** picking from the list an agent that had already answered cut its
  voice at once, and the screen stayed on "Answering".
- **Fixed, in 0.3.8:** three short messages in Portuguese ran over their edge on the square board. A test now measures them all.
- **A platform and its plugin talk both ways** ([Connecting a platform](connecting-a-platform.md), decision 80): the person
  connects it in the dashboard, the plugin asks, and the platform sends events that wake the plugin. On the real square
  board, with a service at home and a stand-in for the platform, an event reached the plugin and came back in 106 to 183 ms, and
  the biggest arrived whole. At rest the gadget keeps 78.9 KB free, as in 0.3.3. Not tried: a real platform, the round board
  (only in the simulator), and https from production.
- **The Assistant's brain is the owner's choice:** the dashboard's **IA** (AI) keeps model accounts (14 providers, OpenCode Go included) apart
  from voice accounts, each with its own key ([Voice](voice.md#turning-it-on), decision 79). Tested against stand-ins and in
  a real browser; no real key of any provider was used. The gadget's texts say **IA** since 0.3.4.
- **Effort for each model:** beside each model in **IA** the owner picks how hard it thinks, only among the levels it has (decision 96).
  Checked with the real lists of 2026-12-23: OpenCode Go 27 of 33 models with levels and 6 without; Command Code 89 of 118, with 5 that
  nobody tells; OpenRouter 274 of 477, with 5. Each provider's request was tested against stand-ins, not with real keys. Command Code's
  documentation does not name the effort field: it goes in OpenAI's format, which it says it follows.
- **OpenAI through its Responses API** (decision 97): by its documentation, `gpt-6-luna` refused the brain's tools in the old format.
- **Fixed: the brain's tabs took the screen down.** In new Chromium browsers scrolling answers with a promise, and the dashboard handed it to React as a
  clean-up. Checked on Chromium 159: every tab opens, at desktop and phone sizes. A rule in the checks refuses that mistake.
- **Groq hears** (decision 98), and the model that hears comes from a list. Tested with stand-ins, not with a real key.
- **The dashboard changes screens at once:** each screen used to start empty and ask for its data again on every visit. The
  data now stays above the screens (decision 78). Checked in a real browser: ten clicks, one picture each, no new request.
- **Fixed (#7, live):** the dashboard went all grey on a click in the menu. A test now goes through the whole menu, a
  screen that fails says so in its own place, and React's own rules run in the checks.
- **In 0.3.3 too:** on the round board the question ran over the voice's ring, and any contact kept the screen lit. The
  owner's round gadget went from 55% to 5% in two hours in a pocket: the contact is the likely cause, not a proven one. The
  gadget now logs [where the battery goes](power.md#where-the-battery-goes), so the next time tells.

## The plugin base

| Part | State |
|---|---|
| agentes.chat out of the service and the dashboard | done |
| Package format 2: author, permissions, signature, no fixed number | done |
| The gadget asks before a plugin runs, and enforces what was allowed | done |
| In the memory only while it is open | done |
| Use as Home, a row in Settings, notices | done; tried only on the computer, no real plugin uses them yet |
| Settings › Memory | done |
| Motion sensor, and the Level plugin as the proof | done; the owner tilted both and the sensor's axes were wrong, on each in its own way. Fixed, and checked by the owner on both |
| Installing by Wi-Fi, from the dashboard, with a library | done; tried on the square board against a service at home: half a second for a small one, 17 s for 3 MB. Not tried on the round board, nor over https from production |
| The store: built and signed by GitHub on merge, read by every dashboard, with **Update** | built and tested against a stand-in for GitHub; the key is in the repository's secrets; the workflow ran and published the first two |
| A plugin by its author's GitHub link, with its updates | built and tested against a stand-in for GitHub |
| A plugin nobody reviewed: a plain notice, no red | built, drawn in the design system; not on the boards yet |
| Messages between a platform and its plugin | done with a stand-in for the platform, on the square board; a map to translate comes when a platform needs it |
| Hearing the person and speaking, for a plugin; its screen opening by itself; pages and parts that scroll (API 0.6) | built, tested on the computer with a stand-in for the voice; not tried with a real voice |
| The agentes.chat plugin, on the gadget | built: the sixteen screens live, 25 pictures a second, tested on both screen sizes on the computer, also with a real agentes.chat (0.1.35 with the module below, on a database of its own; only the models were stand-ins): connecting, talking, a proposed agent, an approval, and questions answered by a button, from a list and by voice (0.2.0, decision 105). On the square board, with made-up agents, each picture takes 6 to 18 ms to make and about 14 to show. The owner ran 0.1.0 on both boards with a real voice and a real model |
| Replacing the whole gadget's sounds, quick access, lock | planned, when a plugin needs them |

Internal memory on the square board, with this: 81.7 KB free at rest (the floor is 76.4). While a 3 MB plugin downloads it goes
down to 65.2 KB, for the network's buffers, and comes back.

## Next, in order

1. **The agentes.chat plugin 0.5.0, by the platform's official MCP** (decision 123): in the repository's releases since 2026-12-26. Its [translator](translators.md) logs in with
   OAuth and does the agents with their looks, a talk, questions, choice cards, votes, approvals, events, stopping, the last conversation, and what is
   answered in the app meanwhile. Tested against a real agentes.chat on this computer, unchanged, by `plugins/agentes-chat/tests/translator.e2e.ts`
   and, with the simulator, `tests/live.ts`; only the models were stand-ins. Not tried: the round board, a real AI, agentes.chat's own cloud, a whole day of use, and a connection made before to a server with the module.
   It needs firmware 0.3.15 (API 0.10). Known gaps: what the MCP does not show is decided in the app, a call from an agent comes up to 30 seconds
   late, and the accent color of a workspace is not told (the agents keep the usual blue). The module's idea was declined for now
   in their issue #3464, and [#3693](https://github.com/agentes-chat/agentes-chat/pull/3693) is open without a review; nothing depends on it.
2. **The agentes.chat plugin on the boards:** a talk with a real voice and a real model, on both.
3. **[Everything Agentes Charm did](charm-parity.md)**, decoupled and as a module (decision 103): the list says what exists
   and what is missing.
   Found on 2026-12-26 by the end-to-end test: spoken to while its AI was down, an agent left the gadget on "Thinking…" from the
   second question on, and the reason of a wait never arrived. Fixed in the module and seen on the simulated screen; not on a board.
4. **Other platforms, each a plugin of its own:** in the order Tucano, Orca, T3 Code, OpenBot. The Tucano plugin's screens and
   living faces are written (`plugins/tucano`) and were approved by the owner on 2026-12-26. Its [translator](translators.md) speaks with a real Tucano
   0.9.1 through the service: pairing, agents, a talk, a question, an approval, a routine and stopping, by
   `plugins/tucano/tests/translator.e2e.ts`, with Tucano's test engine in the place of an AI and a stand-in for the gadget. The same
   test covers what Tuca proposes: a new agent, a team, a change to an agent (each on its card), and a routine that he put in by
   himself; a channel, lent folders and what does not fit whole on the gadget are decided in Tucano. On both boards a change was asked for by voice and accepted
   on 2026-12-26; the cards of a team and of a new agent were seen only on the simulated screen. Not tried: a real AI. The whole path was tried on the square board on 2026-12-26 with
   that Tucano, over the Wi-Fi: installed from the dashboard, agents and faces, a talk, a question with options and one by voice, an
   approval, the answer aloud, the question before a stop (a stand-in heard and spoke, in the place of a voice account).
   The round board did the same on 2026-12-26 beside the router, plus stopping an agent: some 21 ms a picture then.
   There the package had come by the cable, and the hour of the last conversation, now the gadget's own, was tried only in the service's test.
   Since the same day each agent comes in with its own face when the person swipes: the others are made ahead and kept packed. Tried on
   the round board in every finish (flat 0.1 s, fur 0.4 s, glass 0.7 s to make ready), and a color or a finish changed in Tucano came
   to both boards in seconds. An own shape is flat in fur, as in Tucano; its glass is made on the gadget, once: it stays in the external memory (320 KB at most, for all of them) while the app is closed, so opening again on it shows it in glass at once. After the gadget starts it is made by itself, with nobody waiting; only when the app opens in the first seconds is it flat, for some 4 s. Its outline, a line of text, is remembered with the last agent; no picture goes to the flash. Tried on the square board on 2026-12-26. On the round one, on 2026-12-27, it sometimes never came: it went some 70 KB past the 2 MB a plugin may have, and nobody tried again. Since Tucano 0.2.1 it is made ahead without the flat one that nobody sees, the pictures of who is far leave for a moment, and it is tried again when there was no memory. Seen on the round board: there on arrival after some seconds on the agent beside it; arriving right after power on, flat for more than 4 s, a time not measured precisely.
   What an agent asks shows on that agent only, a task can be stopped whatever waits, and a question can be left with no answer: the x in its card closes it in Tucano, and in agentes.chat, too. Tried on 2026-12-26 on the square board with that Tucano and with a real agentes.chat (0.5.0, by its MCP: talking, stopping, a question, the x and an approval), both on a computer beside it. The owner approved the x.
   Not tried: many agents, and an own shape other than the last agent's with the gadget offline since it was turned on (the plain face stands in).
   The dashboard's dialog for the code is written and approved. Missing: reaching a Tucano that is only on the person's computer. The screens were tried on the simulator and the round board. On the
   round board, before drawing: 6 to 13 ms a picture at rest, 16 to 30 while thinking, over the 20 ms guideline for fur and glass.
   The peaks of 148 ms when a glass face arrived are gone: the worst picture took 42 ms on the round board and 23 ms on the square, on
   2026-12-26. Untouched for five seconds, an agent's screen keeps the processor busy 23% (fur) to 53% (glass) of the time on the round
   board and 22 to 28% on the square; the last conversation, 21% on both. Memory, on the computer: 1.5 MB at most on the round, 0.5 MB on the square.
   On the square board, a whole picture: 9 to 12 ms, also with a fur face that thinks. Its battery cost was not measured. T3 Code and OpenBot were only studied. See the
   [roadmap](roadmap.md#11-other-platforms).

After that: development channel, signed images, AI limits, Bluetooth, Alarm, notices with a voice.

Asked by the owner on 2026-12-26, for when the Tucano plugin works end to end: the store as a real app store, with a banner and a
description of each plugin, apart from what is installed.

## Waiting for the owner

- The plugin screens (21 to 21i), Memory (23), Working (24 to 24d) and the dashboard's Plugins: built already, to be approved or changed.
- Keeping a copy of the signing key somewhere safe.
- Adding a model account in **IA** and talking to it: the first try with a real key. A decision
  account makes the memory safer.
- Connecting a service of theirs in **Cérebro › Serviços**: the first real login.
- Updating the two gadgets to 0.3.12 and then the agentes.chat plugin to 0.4.0, and using the round one on the battery, to read its battery log.

## Never tested yet

The swipe between agents of 0.3.9 on the square board; what 0.3.9 saves in battery; the owner's production agentes.chat.
