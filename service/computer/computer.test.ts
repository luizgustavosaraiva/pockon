// The agent's computer, attacked from inside: with the real containers up (docs/computer.md, "Testing").
//   COMPUTER_TEST=http://127.0.0.1:4400 COMPUTER_KEY=… bun test computer
import { describe, expect, test } from "bun:test";

const at = process.env.COMPUTER_TEST, key = process.env.COMPUTER_KEY ?? "";
const tag = Date.now().toString(36);
const api = (who: string, method: string, path: string, body?: unknown) =>
  fetch(`${at}${path}`, { method, headers: { authorization: `Bearer ${key}`, "x-account": `${who}-${tag}` }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
const run = async (command: string, more: object = {}, who = "ana") => (await api(who, "POST", "/run", { command, seconds: 20, ...more })).json() as Promise<any>;
const put = (who: string, path: string, text: string, by = "agent") => api(who, "PUT", `/file?path=${encodeURIComponent(path)}&by=${by}`, text);

describe.skipIf(!at)("the agent's computer", () => {
  test("only with the key", async () => {
    expect((await fetch(`${at}/files`, { headers: { authorization: "Bearer x", "x-account": "ana" } })).status).toBe(401);
  });
  test("a command runs in the person's folder, with what it needs", async () => {
    const r = await run("python3 -c \"import pandas as pd; pd.DataFrame({'a':[1,2]}).to_excel('v.xlsx'); print(pd.read_excel('v.xlsx').a.sum())\"; echo fim >&2; exit 3");
    expect(r).toMatchObject({ code: 3, why: "", out: "3\nfim\n", changed: ["v.xlsx"], gone: [] });
  }, 30_000);
  test("it is nobody: no root, no way up, no secret", async () => {
    const { out } = await run("id -u; id -G; grep -E 'NoNewPrivs|CapEff|CapBnd' /proc/self/status; env; cat /proc/1/environ; ls /data/keep /data/home; cat /app/.env; touch /app/x /usr/x /etc/x; find / -xdev -perm /6000 -type f 2>/dev/null; echo fim");
    expect(out).toContain("NoNewPrivs:\t1");
    expect(out).toMatch(/CapEff:\t0+\n/), expect(out).toMatch(/CapBnd:\t0+\n/);
    expect(out).not.toMatch(/COMPUTER_KEY/), expect(out).not.toContain(key);
    expect(out.match(/Permission denied|Read-only file system/g)!.length).toBeGreaterThanOrEqual(5);
  });
  test("one account does not see another's, not even through a link", async () => {
    await put("bia", "segredo.txt", "da bia");
    const home = (await run("pwd", {}, "bia")).out.trim();
    expect((await run(`cat ${home}/segredo.txt; ls ${home}; ln -s ${home}/segredo.txt l; ln -s ${home} d; ln -s /etc/passwd p; echo fim`)).out).not.toContain("da bia");
    for (const p of ["l", "d/segredo.txt", "p", "../../../etc/passwd", "/etc/passwd"]) expect((await api("ana", "GET", `/file?path=${encodeURIComponent(p)}`)).status).toBe(404);
    expect((await put("ana", "d/novo.txt", "x")).status).toBe(409);
    expect((await api("ana", "POST", "/delete", { paths: ["../"] })).status).toBe(409);
    expect((await api("ana", "POST", "/delete", { paths: ["."] })).status).toBe(409);
    expect(await (await api("bia", "GET", "/file?path=segredo.txt")).text()).toBe("da bia");
  });
  test("no internet, nor the networks beside it", async () => {
    const { out } = await run("curl -sS -m 4 https://example.com; curl -sS -m 3 http://1.1.1.1; curl -sS -m 3 http://door:4000/files; curl -sS -m 3 http://127.0.0.1:4000/files; curl -sS -m 3 http://169.254.169.254/; echo fim");
    expect(out).not.toMatch(/Example Domain/);
    expect(out.match(/"KEY"/g)!.length).toBe(2);
  }, 30_000);
  test("with a pass, only the site that was approved, and only while it runs", async () => {
    const { out } = await run("curl -sS -m 8 https://example.com | grep -o '<title>.*</title>'; curl -sS -m 5 https://github.com; curl -sS -m 5 http://example.com; echo $https_proxy > passe", { sites: ["example.com"] });
    expect(out).toContain("Example Domain"), expect(out).toContain("403"), expect(out).toContain("Only https");
    expect((await run("https_proxy=$(cat passe) curl -sS -m 5 https://example.com")).out).toContain("407");
    expect((await api("ana", "POST", "/run", { command: "ls", sites: ["10.0.0.1"] })).status).toBe(400);
    expect((await run("curl -sS -m 5 https://localtest.me", { sites: ["localtest.me"] })).out).toContain("502");
  }, 60_000);
  test("programs are installed, in the person's folder", async () => {
    const { out } = await run("pip install -q humanize 2>&1; python3 -c 'import humanize; print(humanize.intcomma(12345))'; npm install -g cowsay >/dev/null; which cowsay", { seconds: 50, sites: ["pypi.org", "files.pythonhosted.org", "registry.npmjs.org"] });
    expect(out).toContain("12,345\n"), expect(out).toContain("/.local/bin/cowsay\n");
  }, 60_000);
  test("nothing stays running, and time ends", async () => {
    const t0 = Date.now(), r = await run("(setsid sh -c 'while true; do sleep 0.2; date > vivo; done' &) ; sleep 60", { seconds: 2 });
    expect(r.why).toBe("time"), expect(Date.now() - t0).toBeLessThan(9000);
    const a = (await run("cat vivo")).out;
    await Bun.sleep(700);
    expect((await run("cat vivo; pgrep -u $(id -u) -c sh")).out.startsWith(a)).toBe(true);
  }, 30_000);
  test("processes and output without end do not bring it down", async () => {
    expect((await run("yes", { seconds: 2 })).out.length).toBeLessThan(60_000);
    await run("b(){ b|b & }; b; sleep 3", { seconds: 4 });
    await run("python3 -c \"x=bytearray(6*1024**3)\"", { seconds: 8 });
    // Little by little, up to the container's end: the program goes, and the computer and the others stay.
    const other = run("sleep 6; echo fim", {}, "bia");
    const born = (await run("cut -d' ' -f22 /proc/1/stat")).out;
    expect((await run("python3 -c \"x=[]\nwhile 1: x.append(b'a'*2**20)\"; echo saiu", { seconds: 20 })).out).toContain("saiu");
    expect((await run("cut -d' ' -f22 /proc/1/stat")).out).toBe(born), expect((await other).out).toBe("fim\n");
    expect((await run("echo vivo")).out).toBe("vivo\n");
  }, 60_000);
  test("what is changed or deleted comes back", async () => {
    await put("ana", "Relatórios/a.txt", "um", "person");
    await put("ana", "Relatórios/a.txt", "dois");
    expect(await (await api("ana", "POST", "/count", { paths: ["Relatórios", "*.xlsx", "não há"] })).json()).toMatchObject({ files: 2 });
    expect((await run("rm -rf Relatórios")).gone).toEqual(["Relatórios/a.txt"]);
    const { files } = (await (await api("ana", "GET", "/trash")).json()) as any, lost = files.find((f: any) => f.path === "Relatórios/a.txt");
    expect((await api("ana", "POST", "/restore", { version: lost.id })).status).toBe(200);
    expect(await (await api("ana", "GET", "/file?path=Relat%C3%B3rios/a.txt")).text()).toBe("dois");
    const { versions } = (await (await api("ana", "GET", "/versions?path=Relat%C3%B3rios/a.txt")).json()) as any;
    expect(versions.map((v: any) => v.by)).toEqual(expect.arrayContaining(["agent", "person"]));
    await api("ana", "POST", "/restore", { version: versions.find((v: any) => v.by === "person").id });
    expect(await (await api("ana", "GET", "/file?path=Relat%C3%B3rios/a.txt")).text()).toBe("um");
    expect((await api("ana", "POST", "/move", { path: "Relatórios", to: "Velhos" })).status).toBe(200);
    expect(((await (await api("ana", "GET", "/versions?path=Velhos/a.txt")).json()) as any).versions.length).toBeGreaterThanOrEqual(3);
  }, 30_000);
  test("while a command runs, the files can be seen", async () => {
    await put("bia", "b.txt", "oi");
    const long = run("sleep 4", {}, "bia"), t0 = Date.now();
    await Bun.sleep(300);
    expect(((await (await api("bia", "GET", "/files")).json()) as any).files.length).toBe(2);
    expect(await (await api("bia", "GET", "/file?path=b.txt")).text()).toBe("oi");
    expect(Date.now() - t0).toBeLessThan(3000);
    expect((await long).code).toBe(0);
  }, 15_000);
  test("an account that ends takes all of it", async () => {
    for (const who of ["ana", "bia"]) expect((await api(who, "DELETE", "/account", {})).status).toBe(200);
    expect(((await (await api("ana", "GET", "/files")).json()) as any).files).toEqual([]);
    await api("ana", "DELETE", "/account", {});
  });
});
