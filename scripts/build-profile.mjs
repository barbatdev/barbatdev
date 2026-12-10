// Generates the dynamic parts of the profile from live GitHub, gayanvoice and YouTube data:
// assets/hero.svg, assets/projects/*.svg and the README blocks between <!-- name:start/end --> markers.
// Run: GITHUB_TOKEN=... node scripts/build-profile.mjs
// Visual spec: RefactorIA design system (dark theme), artboard "03-editorial".
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const USER = "barbatdev";
const COUNTRY = "uruguay";
const COUNTRY_LABEL = "Uruguay";
const OUT = new URL("../assets/hero.svg", import.meta.url);
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required");

// RefactorIA tokens (design/system.md, dark theme)
const T = {
  bg: "#0b0714", bg3: "#2c2144", text: "#ffffff", text2: "rgba(255,255,255,0.6)",
  border: "rgba(255,255,255,0.2)", brand: "#7127ff", spark: "#ffb547",
};

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "barbatdev-profile" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GraphQL failed: ${JSON.stringify(json.errors ?? res.status)}`);
  return json.data;
}

async function text(url) {
  const res = await fetch(url, { headers: { "User-Agent": "barbatdev-profile" } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.text();
}

async function rank() {
  // committers.top ranks against the real country population and refreshes daily.
  // user_public is the public-contributions ranking, the same metric the hero shows.
  const data = JSON.parse(await text(`https://committers.top/rank_only/${COUNTRY}.json`));
  const idx = (data.user_public ?? []).indexOf(USER);
  if (idx < 0) throw new Error(`${USER} is not in the committers.top ${COUNTRY} ranking`);
  const html = await text(`https://committers.top/${COUNTRY}_public`);
  const total = Number(html.match(/There are\s*<b>([\d,]+)<\/b>\s*total users/)?.[1]?.replace(/,/g, ""));
  if (!total) throw new Error("Could not parse the committers.top population");
  return { pos: idx + 1, total };
}

async function activity() {
  const { user } = await gql(`query($login:String!){ user(login:$login){ createdAt contributionsCollection {
      totalPullRequestContributions totalRepositoriesWithContributedPullRequests
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } } } }`, { login: USER });
  const cc = user.contributionsCollection;
  const lastYear = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);

  // Every day since the account was created, one year window per query, for the streaks.
  const days = new Map();
  let from = new Date(user.createdAt);
  const now = new Date();
  while (from < now) {
    const to = new Date(Math.min(from.getTime() + 364 * 864e5, now.getTime()));
    const { user: u } = await gql(`query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){
        contributionsCollection(from:$from,to:$to){ contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`,
      { login: USER, from: from.toISOString(), to: to.toISOString() });
    for (const d of u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays)) days.set(d.date, d.contributionCount);
    from = new Date(to.getTime() + 864e5);
  }
  const all = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
  let longest = 0, run = 0;
  for (const [, n] of all) { run = n > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  // Today may still be empty: the current streak counts back from yesterday in that case.
  let i = all.length - 1;
  if (all[i]?.[1] === 0) i--;
  let current = 0;
  for (; i >= 0 && all[i][1] > 0; i--) current++;

  const byMonth = new Map();
  for (const d of lastYear) byMonth.set(d.date.slice(0, 7), (byMonth.get(d.date.slice(0, 7)) ?? 0) + d.contributionCount);
  const months = [...byMonth.entries()].slice(-12).map(([m, n]) => ({ m, n }));

  return {
    total: cc.contributionCalendar.totalContributions,
    prs: cc.totalPullRequestContributions,
    repos: cc.totalRepositoriesWithContributedPullRequests,
    current, longest, months,
  };
}

const fmt = (n) => n.toLocaleString("es-UY");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const font = (file) => readFileSync(new URL(`./fonts/${file}`, import.meta.url)).toString("base64");

function render(r, a) {
  const W = 960, H = 520;
  // Curve: right side, same box as the artboard.
  const cx = 540, cy = 96, cw = 380, ch = 200;
  const max = Math.max(...a.months.map((m) => m.n), 1);
  const pts = a.months.map((m, i) => [cx + (i * cw) / (a.months.length - 1), cy + ch - (m.n / max) * ch]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${cx + cw} ${cy + ch} L${cx} ${cy + ch} Z`;
  const peakIdx = a.months.findIndex((m) => m.n === max);
  const [px, py] = pts[peakIdx];
  const peakLabel = `${fmt(max)} · ${MONTHS[Number(a.months[peakIdx].m.slice(5)) - 1]}`;
  const top3 = Math.max(1, Math.ceil((r.pos / r.total) * 100));

  const facts = [
    [fmt(a.total), "contribuciones en 12 meses"],
    [fmt(a.prs), `PRs en ${a.repos} repositorios`],
    [`${a.current} días`, `de racha · récord ${a.longest}`],
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-labelledby="t d">
<title id="t">Juan Barbat: puesto ${r.pos} de ${COUNTRY_LABEL} en contribuciones públicas</title>
<desc id="d">Puesto ${r.pos} de ${r.total} en ${COUNTRY_LABEL}. ${fmt(a.total)} contribuciones en 12 meses, ${fmt(a.prs)} PRs en ${a.repos} repositorios, racha de ${a.current} días con récord de ${a.longest}. Maintainer de Gentle-AI, embajador de NaN.Builders, RefactorIA.</desc>
<style>
@font-face{font-family:"Inter";font-weight:400;src:url(data:font/woff2;base64,${font("inter-regular.woff2")}) format("woff2")}
@font-face{font-family:"Inter";font-weight:500;src:url(data:font/woff2;base64,${font("inter-medium.woff2")}) format("woff2")}
@font-face{font-family:"FiraBeard";src:url(data:font/woff2;base64,${font("FiraCodeNerdFontMonoBeard-Regular.woff2")}) format("woff2")}
.sans{font-family:Inter,system-ui,sans-serif}
.mono{font-family:FiraBeard,"Fira Code",ui-monospace,Menlo,monospace}
.h{font-weight:500;letter-spacing:-0.03em}
.num{animation:focus .9s cubic-bezier(.16,1,.3,1) both}
.ln{stroke-dasharray:1200;stroke-dashoffset:1200;animation:draw 2s .4s cubic-bezier(.16,1,.3,1) forwards}
@keyframes focus{from{opacity:0;filter:blur(8px)}}
@keyframes draw{to{stroke-dashoffset:0}}
@media (prefers-reduced-motion:reduce){.num{animation:none}.ln{stroke-dashoffset:0;animation:none}}
</style>
<defs>
<linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.brand}" stop-opacity=".3"/><stop offset="1" stop-color="${T.brand}" stop-opacity="0"/></linearGradient>
<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="12" result="b"/><feFlood flood-color="${T.brand}" flood-opacity=".35"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="16" fill="${T.bg}" stroke="${T.border}"/>
<path d="${area}" fill="url(#ga)"/>
<path class="ln" d="${line}" fill="none" stroke="${T.brand}" stroke-width="3" stroke-linejoin="round"/>
<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="${T.spark}"/>
<text class="mono" x="${(px - 8).toFixed(1)}" y="${(py - 14).toFixed(1)}" text-anchor="end" font-size="13" fill="${T.text2}">${peakLabel}</text>
<text class="mono" x="40" y="64" font-size="14" fill="${T.spark}">juan barbat · ${COUNTRY}</text>
<g class="num" filter="url(#glow)"><text class="sans h" x="32" y="210" font-size="168" fill="${T.brand}">#${r.pos}</text></g>
<text class="sans h" x="40" y="270" font-size="40" fill="${T.text}">El puesto ${r.pos} de ${COUNTRY_LABEL},</text>
<text class="sans h" x="40" y="314" font-size="40" fill="${T.text}">con código público.</text>
<text class="sans" x="40" y="356" font-size="17" fill="${T.text2}">Maintainer de Gentle-AI™ · embajador de NaN.Builders · RefactorIA.</text>
<text class="sans" x="40" y="382" font-size="17" fill="${T.text2}">IA que funciona en producción. Arquitectura que sobrevive a la IA.</text>
<text class="mono" x="${W - 40}" y="382" text-anchor="end" font-size="13" fill="${T.text2}">top ${top3}% de ${r.total}</text>
<line x1="40" y1="414" x2="${W - 40}" y2="414" stroke="${T.border}"/>
${facts.map(([v, l], i) => {
    const x = 40 + i * ((W - 80) / 3);
    return `<text class="sans h" x="${x}" y="458" font-size="32" fill="${T.text}">${esc(v)}</text><text class="sans" x="${x}" y="486" font-size="14" fill="${T.text2}">${esc(l)}</text>`;
  }).join("\n")}
</svg>
`;
}

// ---- Projects: one clickable card per maintained repository ----
const PROJECTS = [
  { repo: "Gentleman-Programming/gentle-ai", name: "Gentle-AI™", desc: "Disciplina de ingeniería para agentes de código." },
  { repo: "Gentleman-Programming/gentle-shell", name: "Gentle-Shell™", desc: "Shell para trabajo controlado con agentes." },
  { repo: "Gentleman-Programming/engram", name: "Engram™", desc: "Memoria persistente para agentes de código." },
  { repo: "refactor-ia/cortex", name: "Cortex", desc: "Capacidades curadas para Pi, OpenCode y Claude Code." },
  { repo: "Gentleman-Programming/gentle-shell-gpui", name: "Gentle-Shell™ GPUI", desc: "App de escritorio nativa en Rust + GPUI." },
  { repo: "egdev6/antena", name: "Antena", desc: "Alerts, bot y widgets para Meld Studio vía MCP." },
];

async function rest(path) {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { Authorization: `bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "barbatdev-profile" },
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

async function project(p) {
  const [repo, contributors] = await Promise.all([
    rest(`repos/${p.repo}`),
    rest(`repos/${p.repo}/contributors?per_page=100`),
  ]);
  // GitHub ranks contributors by commits on the default branch: the card shows that same metric.
  const pos = contributors.findIndex((c) => c.login === USER) + 1;
  return { ...p, stars: repo.stargazers_count, pos, commits: pos ? contributors[pos - 1].contributions : 0 };
}

function renderCard(c) {
  const W = 300, H = 190;
  // Two-line description: GitHub renders the card around 280px wide.
  const words = c.desc.split(" "); const lines = [""];
  for (const w of words) { const l = lines.length - 1; if ((lines[l] + " " + w).trim().length > 30 && lines[l]) lines.push(w); else lines[l] = (lines[l] + " " + w).trim(); }
  const stats = [
    c.pos ? [`#${c.pos}`, "contribuidor"] : null,
    [fmt(c.commits), c.commits === 1 ? "commit" : "commits"],
    [fmt(c.stars), c.stars === 1 ? "estrella" : "estrellas"],
  ].filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-labelledby="t">
<title id="t">${esc(c.name)}: ${stats.map(([v, l]) => `${v} ${l}`).join(", ")}</title>
<style>
@font-face{font-family:"Inter";font-weight:400;src:url(data:font/woff2;base64,${font("inter-regular.woff2")}) format("woff2")}
@font-face{font-family:"Inter";font-weight:500;src:url(data:font/woff2;base64,${font("inter-medium.woff2")}) format("woff2")}
.sans{font-family:Inter,system-ui,sans-serif}.h{font-weight:500;letter-spacing:-0.03em}
</style>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="16" fill="#17102a" stroke="${T.border}"/>
<text class="sans h" x="24" y="48" font-size="24" fill="${T.text}">${esc(c.name)}</text>
${lines.slice(0, 2).map((l, i) => `<text class="sans" x="24" y="${74 + i * 18}" font-size="13" fill="${T.text2}">${esc(l)}</text>`).join("")}
<line x1="24" y1="116" x2="${W - 24}" y2="116" stroke="${T.border}"/>
${stats.map(([v, l], i) => {
    const x = 24 + i * ((W - 48) / stats.length);
    const fill = i === 0 && c.pos ? T.brand : T.text;
    return `<text class="sans h" x="${x}" y="152" font-size="22" fill="${fill}">${esc(v)}</text><text class="sans" x="${x}" y="172" font-size="12" fill="${T.text2}">${esc(l)}</text>`;
  }).join("\n")}
</svg>
`;
}

// ---- README blocks ----
const CHANNELS = [
  { id: "UC7GZzyf9BMjMnXoYxsGWAxQ", name: "RefactorIA Devs" },
];
const md = (s) => String(s).replace(/[\\[\]<>|*_`]/g, (c) => `\\${c}`);
const day = (iso) => { const [y, m, d] = iso.slice(0, 10).split("-"); return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`; };

async function videos(ch) {
  const xml = await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`);
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: e.match(/<yt:videoId>([^<]+)/)?.[1],
    title: e.match(/<title>([^<]+)/)?.[1]?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"),
    published: e.match(/<published>([^<]+)/)?.[1],
  }));
  const long = entries.filter((v) => v.id && v.title && !/#shorts/i.test(v.title)).slice(0, 4);
  if (!long.length) throw new Error(`No videos parsed for ${ch.name}`);
  return long.map((v) => ({ ...v, channel: ch.name }));
}

function videosBlock(list) {
  const cells = list.map((v) => `<td width="50%" valign="top"><a href="https://www.youtube.com/watch?v=${v.id}"><img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="${esc(v.title)}" width="100%"></a><br><sub><code>${esc(v.channel.toLowerCase())}</code> · ${day(v.published)}</sub><br><a href="https://www.youtube.com/watch?v=${v.id}">${esc(v.title)}</a></td>`);
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>\n${cells.slice(i, i + 2).join("\n")}\n</tr>`);
  return `<table>\n${rows.join("\n")}\n</table>`;
}

async function latestPRs() {
  const res = await rest(`search/issues?q=${encodeURIComponent(`author:${USER} is:pr is:merged is:public -user:${USER}`)}&sort=updated&order=desc&per_page=5`);
  if (!res.items.length) throw new Error("No merged PRs found");
  return res.items.map((i) => `- [${md(i.title)}](${i.html_url}) <sub><code>${i.repository_url.split("/").slice(-2).join("/")}</code> · ${day(i.closed_at)}</sub>`).join("\n");
}

function replaceBlock(readme, name, body) {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(readme)) throw new Error(`README marker ${name} not found`);
  return readme.replace(re, `$1\n${body}\n$2`);
}

// Everything is fetched before anything is written: a failure leaves every file as it was.
const [r, a, cards, vids, prs] = await Promise.all([
  rank(), activity(), Promise.all(PROJECTS.map(project)),
  Promise.all(CHANNELS.map(videos)).then((v) => v.flat()), latestPRs(),
]);
const README = new URL("../README.md", import.meta.url);
let readme = readFileSync(README, "utf8");
readme = replaceBlock(readme, "videos", videosBlock(vids));
readme = replaceBlock(readme, "prs", prs);

mkdirSync(new URL("../assets/projects/", import.meta.url), { recursive: true });
writeFileSync(OUT, render(r, a));
for (const c of cards) writeFileSync(new URL(`../assets/projects/${c.repo.split("/")[1]}.svg`, import.meta.url), renderCard(c));
writeFileSync(README, readme);
console.log(`hero: #${r.pos}/${r.total}, ${a.total} contribs, ${a.prs} PRs/${a.repos} repos, streak ${a.current} (max ${a.longest})`);
console.log(`projects: ${cards.map((c) => `${c.name} #${c.pos} ${c.commits} commits ${c.stars}★`).join(" | ")}`);
console.log(`videos: ${vids.length} · prs: ${prs.split("\n").length}`);
