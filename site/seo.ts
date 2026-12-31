// What search engines, chats and assistants read: the tags in each page's head, and the files at the site's root.
import { shopOf } from "./links";
import { esc, words } from "./pixels";

type Texts = Record<string, string>;
export const SITE = "https://pockon.com";
const REPO = "https://github.com/luizgustavosaraiva/pockon", RAW = "https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main";
export type Name = "index" | "install" | "panel" | "links";
export const PATHS = { index: { "pt-BR": "/", en: "/en/" }, install: { "pt-BR": "/instalar/", en: "/en/install/" }, panel: { "pt-BR": "/painel/", en: "/en/dashboard/" }, links: { "pt-BR": "/links/", en: "/en/links/" } } as const;
const at = (name: Name, lang: string) => SITE + PATHS[name][lang as "en"];
const json = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`;

export function head(name: Name, t: Texts, up: string, title: string, about: string, demo: boolean) {
  if (demo) return `<link rel="icon" href="${up}img/icon.svg">`;
  const lang = t.lang!, url = at(name, lang), picture = `${SITE}/share-${lang}.jpg${lang === "en" ? "?v=2" : ""}`, code = lang === "en" ? "en_US" : "pt_BR";
  const meta = { "og:type": "website", "og:site_name": "Pockon", "og:title": title, "og:description": about, "og:url": url, "og:locale": code, "og:locale:alternate": code === "en_US" ? "pt_BR" : "en_US",
    "og:image": picture, "og:image:type": "image/jpeg", "og:image:width": "1200", "og:image:height": "630", "og:image:alt": t.alt_hero! };
  const about_us = [
    { "@type": "WebSite", "@id": `${SITE}/#site`, name: "Pockon", url: `${SITE}/`, inLanguage: ["pt-BR", "en"] },
    { "@type": "SoftwareApplication", "@id": `${SITE}/#pockon`, name: "Pockon", description: t.description, url: at("index", lang), image: picture, applicationCategory: "UtilitiesApplication", operatingSystem: "ESP32-S3",
      isAccessibleForFree: true, license: "https://www.gnu.org/licenses/agpl-3.0.html", sameAs: [REPO], offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
    { "@type": "FAQPage", inLanguage: lang, mainEntity: [1, 2, 3, 4].map((n) => ({ "@type": "Question", name: t[`q${n}`], acceptedAnswer: { "@type": "Answer", text: t[`a${n}`] } })) },
  ];
  return `<link rel="canonical" href="${url}"><link rel="alternate" hreflang="pt-BR" href="${at(name, "pt-BR")}"><link rel="alternate" hreflang="en" href="${at(name, "en")}"><link rel="alternate" hreflang="x-default" href="${at(name, "en")}">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/img/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/${lang === "en" ? "en/" : ""}site.webmanifest">
${Object.entries(meta).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join("")}<meta name="twitter:card" content="summary_large_image">
${name === "index" ? json({ "@context": "https://schema.org", "@graph": about_us }) : ""}`;
}

export async function extras(out: string, pt: Texts, en: Texts, boards: { id: string; maker: string; model: string }[]) {
  const write = (file: string, text: string) => Bun.write(out + file, text);
  await write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  const pages = (["index", "install", "panel", "links"] as const).flatMap((n) => ["pt-BR", "en"].map((l) => `  <url><loc>${at(n, l)}</loc>${["pt-BR", "en"].map((o) => `<xhtml:link rel="alternate" hreflang="${o}" href="${at(n, o)}"/>`).join("")}</url>`));
  await write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pages.join("\n")}\n</urlset>\n`);
  for (const t of [pt, en]) await write(t === en ? "en/site.webmanifest" : "site.webmanifest", JSON.stringify({ name: "Pockon", short_name: "Pockon", description: t.description, lang: t.lang === "en" ? "en-US" : "pt-BR", start_url: t === en ? "/en/" : "/", display: "browser", background_color: "#000000", theme_color: "#000000",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] }));
  const doc = (file: string, name: string, about: string) => `- [${name}](${RAW}/docs/${file}.md): ${about}`;
  await write("llms.txt", `# Pockon

> ${en.description}

Pockon is firmware for small ready-made ESP32-S3 boards with a touch screen, a speaker and microphones, plus a dashboard that each person hosts. Plugins connect it to an agent platform and bring that platform's screens. It is free and open source (AGPL-3.0; the plugin kit is Apache-2.0). ${en.ai_text}

AI that works today: a Claude or ChatGPT plan the person already pays, signing in from the dashboard; an OpenCode Go plan; or an API key. Voice uses its own key.

Supported boards: ${boards.map((b) => `${b.maker} ${b.model} ([AliExpress](${shopOf(b.id)}))`).join(", ")}. The first one only works in its touch version.

## Pages

- [Home](${at("index", "en")}): what it does, the boards, the dashboard and common questions
- [Install](${at("install", "en")}): writes the firmware, the Wi-Fi and the dashboard's address to a board over USB; needs Chrome or Edge on a computer
- [Create your dashboard](${at("panel", "en")}): at home or on a server, with one command, and how to link a gadget to it
- [Links](${at("links", "en")}): where to buy the boards and other ESP32-S3 devices. The shop pays a commission on these links; only the boards above run Pockon
- [Página inicial](${at("index", "pt-BR")}), [instalação](${at("install", "pt-BR")}) and [criar o painel](${at("panel", "pt-BR")}): the same in Brazilian Portuguese

## Documentation

${[doc("getting-started", "Getting started", "from the box to the first conversation"), doc("service", "The dashboard", "how to host it, and its settings"), doc("creating-a-plugin", "Creating a plugin", "how to write, test and publish one"), doc("plugin-model", "The plugin model", "what belongs to the system and what to a plugin"), doc("adding-a-board", "Adding a board", "how to support another board"), doc("status", "Status", "what is done, and what was not tested yet")].join("\n")}

## Optional

- [Source code](${REPO})
`);
  await write("404.html", `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${pt.lost} | Pockon</title><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/style.css"></head>
<body><main class="lost">${words("404", 12)}<h1>${pt.lost}</h1><p lang="en">${en.lost}</p><div class="btns"><a class="btn go" href="/">${pt.lost_go}</a><a class="btn" href="/en/" lang="en" hreflang="en">${en.lost_go}</a></div></main></body></html>`);
  await write("_headers", `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
/film/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800
/img/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800
/inter.woff2
  Cache-Control: public, max-age=31536000, immutable
`);
}
