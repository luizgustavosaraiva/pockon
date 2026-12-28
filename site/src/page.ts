// What both pages do: choosing where the dashboard goes, and copying a command.
for (const list of document.querySelectorAll<HTMLElement>("[role=tablist]")) {
  const tabs = [...list.querySelectorAll<HTMLElement>("[role=tab]")];
  const pick = (tab: HTMLElement) => {
    for (const t of tabs) {
      t.ariaSelected = String(t === tab), (t.tabIndex = t === tab ? 0 : -1);
      document.getElementById(t.getAttribute("aria-controls")!)!.hidden = t !== tab;
    }
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => pick(tab));
    tab.addEventListener("keydown", (e) => {
      const to = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs.at(i - 1) : undefined;
      if (to) e.preventDefault(), pick(to), to.focus();
    });
  });
  pick(tabs[0]!);
}

const copied = document.documentElement.lang === "en" ? "Copied" : "Copiado";
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  const was = b.textContent;
  b.addEventListener("click", async () => {
    await navigator.clipboard.writeText(b.previousElementSibling!.textContent!);
    b.textContent = copied;
    setTimeout(() => (b.textContent = was), 2000);
  });
}
