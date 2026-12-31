"use strict";
const $ = (id) => document.getElementById(id);
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }, del(k) { try { localStorage.removeItem(k); } catch (_) {} } };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const hm = (s) => { const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; };

// ---- where the files come from: a private GitHub repository (with the token), or, for trying it out on this PC, ?data=http://127.0.0.1:8124/
const DATA = new URLSearchParams(location.search).get("data");
let repo = LS.get("pp.repo2", "sandeeptulixolo/Tech"), folder = LS.get("pp.folder", "Becoming-LLM-Engineer/book/podcast"), token = LS.get("pp.token", ""), lib = null, saved = new Set();
const norm = (p) => { const out = []; for (const x of p.split("/")) { if (x === "..") out.pop(); else if (x && x !== ".") out.push(x); } return out.join("/"); };
async function getFile(path, inFolder = folder) {
  if (DATA) { const r = await fetch(DATA.replace(/\/?$/, "/") + path.split("/").map(encodeURIComponent).join("/")); if (!r.ok) throw new Error(r.status + " " + r.statusText + " for " + path); return r; }
  const full = norm((inFolder ? inFolder.replace(/^\/+|\/+$/g, "") + "/" : "") + path);                 // the files stay where the app made them, inside the repository
  const r = await fetch(`https://api.github.com/repos/${inFolder ? repoOf() : repo}/contents/${full.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" } });
  if (!r.ok) {
    let why = r.status + " " + r.statusText;
    if (r.status === 401) why += " (the token is wrong or expired)"; else if (r.status === 403) why += " (rate limit, or the token may not read this repository)"; else if (r.status === 404) why += " (not on GitHub yet: push the repository from your PC; or the token cannot see it)";
    throw new Error(why + " for " + path);
  }
  return r;
}
async function getRoot(path) { return getFile(path, ""); }                 // a file at the repository root (outside any workspace folder)
const diag = (t) => { const d = $("diag"); d.classList.remove("hidden"); d.textContent = t; };

// ---- workspaces: the list the app publishes (podcast-workspaces.json at the repository root), remembered on this phone
// 18 Dec 2026: Becoming-LLM-Engineer moved out of the Tech repository into its own repository. A workspace may now say which repository it lives in ("repo");
// without one it lives in the main repository above. The old Tech path is mapped to the new place, so phones that saved it keep working.
const BECOMING = { name: "Becoming-LLM-Engineer", repo: "sandeeptulixolo/Becoming-LLM-Engineer", folder: "book/podcast" };
const CSA = { name: "Cloud-Solution-Architecture-Prep", repo: "sandeeptulixolo/Cloud-Solution-Architecture-Prep", folder: "podcast" };
const PAKB = { name: "Principal-Architect-Knowledge-Base", repo: "sandeeptulixolo/Principal-Architect-Knowledge-Base", folder: "podcast" };
const DEVOPS = { name: "DevOps-Architect-Mastery", repo: "sandeeptulixolo/DevOps-Architect-Mastery", folder: "podcast" };
const DATA_ARCH = { name: "Enterprise-Data-Architect-Mastery", repo: "sandeeptulixolo/Enterprise-Data-Architect-Mastery", folder: "podcast" };
const CERTS = { name: "Certifications", repo: "sandeeptulixolo/Tech", folder: "Certifications/podcast" };
const BUILT_IN = [BECOMING, CSA, PAKB, DEVOPS, DATA_ARCH, CERTS];   // CSA before others using "podcast", so a phone that saved only the folder gets CSA
const LEGACY = {
  "Becoming-LLM-Engineer/book/podcast": BECOMING,
  "Cloud-Solution-Architecture-Prep/podcast": CSA,
  "Principal-Architect-Knowledge-Base/podcast": PAKB,
  "DevOps-Architect-Mastery/podcast": DEVOPS,
  "Enterprise-Data-Architect-Mastery/podcast": DATA_ARCH,
  "Certifications/podcast": CERTS,
};
const wsKey = (w) => (w.repo || "") + "|" + w.folder;
const fixWs = (w) => {
  if ((!w.repo || w.repo === repo) && LEGACY[w.folder]) return { ...w, ...LEGACY[w.folder] };
  const b = BUILT_IN.find((x) => x.folder === w.folder && (x.repo || "") === (w.repo || ""));
  if (b && !b.empty && w.empty) { const c = { ...w }; delete c.empty; return c; }
  return w;
};
const DEFAULT_WS = BUILT_IN;
const withBuiltIns = (list) => {
  const seen = new Set(), out = [];
  for (const w of list.map(fixWs)) { const k = wsKey(w); if (!seen.has(k)) { seen.add(k); out.push(w); } }
  for (const b of [...BUILT_IN].reverse()) { const k = wsKey(b); if (!seen.has(k)) { seen.add(k); out.unshift(b); } }
  return out;
};
let workspaces = (() => { try { const v = JSON.parse(LS.get("pp.ws", "null")); return withBuiltIns(Array.isArray(v) && v.length ? v : DEFAULT_WS); } catch (_) { return withBuiltIns(DEFAULT_WS); } })();
let curRepo = LS.get("pp.wsrepo", "");                                   // the repository of the chosen workspace ("" = the main repository above)
if (LEGACY[folder]) { curRepo = LEGACY[folder].repo; folder = LEGACY[folder].folder; LS.set("pp.folder", folder); LS.set("pp.wsrepo", curRepo); }
if (!curRepo) { const w0 = workspaces.find((x) => x.folder === folder && x.repo); if (w0) curRepo = w0.repo; }
const isCur = (w) => w.folder === folder && (w.repo || "") === curRepo;
const repoOf = () => curRepo || repo;   // the repository a workspace folder lives in
function renderWs() {
  const s = $("ws"), list = workspaces.some(isCur) || !folder ? workspaces : [...workspaces, { name: folder, folder }];
  s.innerHTML = '<option value="">Choose a workspace…</option>' + list.map((w) => `<option value="${esc(wsKey(w))}">${esc(w.name)}${w.empty ? " (no episodes yet)" : ""}</option>`).join("");
  s.value = list.some(isCur) ? wsKey(list.find(isCur)) : ""; s.classList.remove("hidden");
}
async function loadWorkspaces() {
  renderWs();
  if (DATA || !token) return;
  try { const j = await (await getRoot("podcast-workspaces.json")).json(); if (Array.isArray(j.workspaces) && j.workspaces.length) { workspaces = withBuiltIns(j.workspaces); LS.set("pp.ws", JSON.stringify(workspaces)); renderWs(); } } catch (_) {}
}
$("ws").onchange = () => { const k = $("ws").value; if (!k) return; const i = k.indexOf("|"), f = k.slice(i + 1); curRepo = k.slice(0, i); folder = f; LS.set("pp.wsrepo", curRepo); LS.set("pp.folder", f); $("folder").value = f; curBook = ""; LS.set("pp.book", ""); loadLibrary(); };

// ---- the library: books > chapters > sections
let curBook = LS.get("pp.book", ""), openCh = new Set(JSON.parse(LS.get("pp.open", "[]")));
const allEps = () => lib.books.flatMap((b) => b.chapters.flatMap((c) => c.episodes.map((e) => ({ ...e, book: b, chapter: c }))));
const findEp = (id) => allEps().find((e) => e.id === id);
async function loadLibrary() {
  $("msg").textContent = "Loading the library…"; $("msg").className = "muted";
  try {
    const t0 = performance.now();
    lib = await (await getFile("index.json")).json();
    if (!lib.books) lib = { books: [{ id: "book", title: lib.title || "Library", chapters: lib.chapters || [] }] };
    $("msg").textContent = ""; diag(`index.json loaded in ${Math.round(performance.now() - t0)} ms from ${DATA || repoOf()}`);
    await refreshSaved(); renderLibrary(); $("connect").classList.add("hidden");
  } catch (e) {
    const w = workspaces.find(isCur);
    if (w && w.empty && /^404\b/.test(e.message)) {                  // listed, but nothing is published yet: say so instead of showing an error
      lib = null; $("msg").className = "muted"; $("crumb").textContent = "Library"; $("library").innerHTML = ""; $("q").classList.add("hidden"); $("connect").classList.add("hidden");
      $("msg").textContent = `${w.name} has no published episodes yet. Its scripts are being written and voiced; open it again after its first episodes are pushed to GitHub.`;
      return;
    }
    $("msg").className = "err";
    $("msg").textContent = (e instanceof TypeError ? "The browser could not reach the data (network, or the browser blocked the request: this is the CORS check). " : "") + e.message;
    $("connect").classList.remove("hidden");
  }
}
async function refreshSaved() { saved = new Set(); try { const c = await caches.open("pp-audio"); for (const k of await c.keys()) saved.add(decodeURIComponent(new URL(k.url).pathname.replace("/audio/", ""))); } catch (_) {} }
function depthTag(e) { return e.depth === "essentials" ? '<span class="tag ess">⚡ Essentials</span>' : '<span class="tag">Deep Dive</span>'; }
// which voice engine made a section (index.json "engine", 6 Dec 2026)
const ENGINES = { voicestudio: "VoiceStudio", kokoro: "Kokoro", chirp: "Google Chirp", edge: "Edge", polly: "Amazon Polly", gemini: "Gemini" };
function engName(k) { return k ? ENGINES[k] || k.charAt(0).toUpperCase() + k.slice(1) : ""; }
function voiceSummary(eps) {                                          // "voice: VoiceStudio" or "voices: VoiceStudio 18 · Kokoro 3"
  const n = {}; eps.forEach((e) => { if (e.engine) n[e.engine] = (n[e.engine] || 0) + 1; });
  const ks = Object.keys(n).sort((a, b) => n[b] - n[a]);
  if (!ks.length) return "";
  return ks.length === 1 ? `🎙 voice: ${engName(ks[0])}` : "🎙 voices: " + ks.map((k) => `${engName(k)} ${n[k]}`).join(" · ");
}
function secRow(e) {
  const pos = +LS.get("pp.pos." + e.id, 0), done = pos > 0 && e.duration ? Math.min(99, Math.round(pos / e.duration * 100)) : 0;
  const dot = saved.has(e.id) ? "saved" : done ? "part" : e.published ? "pub" : "";
  const meta = e.published ? `${hm(e.duration)}${done ? " · " + done + "% played" : ""}${saved.has(e.id) ? " · saved on this phone" : ""}` : `${hm(e.duration)} · not published yet`;
  const vid = (e.engine ? " · 🎙 " + esc(engName(e.engine)) : "") + (e.videos && e.videos.length ? " · 🎬 video" : "");
  return `<button class="sec ${e.published ? "" : "off"}" ${e.published ? `data-ep="${esc(e.id)}"` : "disabled"}><span class="dot ${dot}"></span><span class="t"><b>${esc(e.title)}</b><span class="m">${meta}${vid}</span></span>${depthTag(e)}</button>`;
}
function chapterVideoRow(c) {                                      // a chapter's own video, at the top of its sections
  const v = c.videos && c.videos[0]; if (!v) return "";
  return `<button class="sec vrow" data-video="${esc(v.url)}" data-vtitle="${esc(c.title)}"><span class="dot vid"></span><span class="t"><b>🎬 Chapter video</b><span class="m">${v.mb ? v.mb + " MB · " : ""}plays full screen</span></span></button>`;
}
function renderLibrary() {
  const q = $("q").value.trim().toLowerCase();
  $("q").classList.toggle("hidden", !curBook);
  const book = lib.books.find((b) => b.id === curBook);
  if (!book) {                                                      // top level: the books (folders)
    $("crumb").textContent = "Library";
    $("library").innerHTML = lib.books.map((b) => { const n = b.chapters.reduce((a, c) => a + c.episodes.length, 0), pub = b.chapters.reduce((a, c) => a + c.episodes.filter((e) => e.published).length, 0), dur = b.chapters.reduce((a, c) => a + c.episodes.reduce((x, e) => x + e.duration, 0), 0);
      return `<button class="chap" style="display:block;width:100%;padding:0;text-align:left" data-book="${esc(b.id)}"><span class="chead"><span style="font-size:22px">📁</span><span class="ct">${esc(b.title)}<span class="cs">${b.chapters.length} chapters · ${n} sections · ${hm(dur)} of audio · ${pub} published</span></span><span class="car">›</span></span></button>`; }).join("");
    renderResume(); return;
  }
  $("crumb").innerHTML = `<span style="cursor:pointer;color:var(--mute)" id="crumbLib">Library</span> › ${esc(book.title)}`;
  $("crumbLib").onclick = () => { curBook = ""; LS.set("pp.book", ""); renderLibrary(); };
  $("library").innerHTML = book.chapters.map((c) => {
    const eps = q ? c.episodes.filter((e) => (e.title + " " + c.title).toLowerCase().includes(q)) : c.episodes;
    if (!eps.length) return "";
    const open = q || openCh.has(c.id), dur = c.episodes.reduce((a, e) => a + e.duration, 0), pub = c.episodes.filter((e) => e.published).length;
    return `<div class="chap ${open ? "open" : ""}" data-chap="${esc(c.id)}"><button class="chead" data-toggle="${esc(c.id)}"><span class="car">▶</span><span class="ct">${esc(c.title)}<span class="cs">${c.episodes.length} sections · ${hm(dur)} · ${pub} published</span>${voiceSummary(c.episodes) ? `<span class="cs cv">${esc(voiceSummary(c.episodes))}</span>` : ""}</span></button><div class="secs">${chapterVideoRow(c)}${eps.map((e) => secRow({ ...e })).join("")}</div></div>`;
  }).join("") || '<p class="muted">Nothing matches.</p>';
  renderResume();
}
function renderResume() {
  const le = lib && findEp(LS.get("pp.last", ""));
  $("resume").innerHTML = le ? `<button class="card primary" style="width:100%;text-align:left" data-ep="${esc(le.id)}">▶ Continue: ${esc(le.title)} · ${fmt(+LS.get("pp.pos." + le.id, 0))}</button>` : "";
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-book]"); if (b) { curBook = b.dataset.book; LS.set("pp.book", curBook); renderLibrary(); return; }
  const t = ev.target.closest("[data-toggle]"); if (t) { const id = t.dataset.toggle; openCh.has(id) ? openCh.delete(id) : openCh.add(id); LS.set("pp.open", JSON.stringify([...openCh])); renderLibrary(); return; }
  const v = ev.target.closest("[data-video]"); if (v) { playVideo(v.dataset.video, v.dataset.vtitle || ""); return; }
  const e = ev.target.closest("[data-ep]"); if (e) openEpisode(e.dataset.ep);
});
$("q").addEventListener("input", renderLibrary);

// ---- the section: audio, captions, and the book text that follows the voice
const A = new Audio(); A.preload = "auto";
let ep = null, turns = [], chaps = [], objUrl = "", sleepT = 0, curCap = -1, curBlk = -1, loadSeq = 0, anchors = [], blkOfTurn = [], lastTouch = 0, mermaidReady = null;
async function audioBlob(e) {
  const key = new Request("https://pp.local/audio/" + encodeURIComponent(e.id)), c = await caches.open("pp-audio");
  const hit = await c.match(key);
  if (hit) return { blob: await hit.blob(), cached: true };
  const r = await getFile(`${e.id}.m4a`), total = e.bytes || +r.headers.get("content-length") || 0, rd = r.body.getReader(), parts = []; let got = 0; const t0 = performance.now();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;
    $("loadBar").value = total ? got / total * 100 : 0; $("loadTxt").textContent = `Downloading the audio… ${(got / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB`; }
  const blob = new Blob(parts, { type: "audio/mp4" });
  try { await c.put(key, new Response(blob, { headers: { "Content-Type": "audio/mp4" } })); saved.add(e.id); } catch (_) {}
  return { blob, cached: false, secs: (performance.now() - t0) / 1000, mb: got / 1e6 };
}
marked.use({ renderer: { image(href, title, text) { href = typeof href === "object" && href ? href.href : href; text = typeof href === "object" ? "" : text; return `<img data-src="${esc(href || "")}" alt="${esc(text || "")}">`; } } });
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" };
let imgSeq = 0;
async function loadImages() {                                       // the book's pictures come from the repository like everything else (a private repository cannot be an <img> address)
  const seq = ++imgSeq, imgs = [...document.querySelectorAll("#read img[data-src]")];
  const c = await caches.open("pp-img").catch(() => null);
  let next = 0;
  const one = async () => {
    while (next < imgs.length && seq === imgSeq) {
      const im = imgs[next++], src = im.dataset.src; im.removeAttribute("data-src");
      if (!src || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) { im.title = "An image from another web site is not loaded."; im.alt = "[external image not loaded] " + im.alt; continue; }
      const key = new Request("https://pp.local/img/" + encodeURIComponent(src));
      try {
        let blob; const hit = c && await c.match(key);
        if (hit) blob = await hit.blob();
        else {
          const r = await getFile("../" + src.replace(/^\.?\//, ""));                  // relative to the book folder, which is the podcast folder's parent
          blob = new Blob([await r.arrayBuffer()], { type: MIME[(src.split(".").pop() || "").toLowerCase()] || "image/png" });
          if (c) c.put(key, new Response(blob, { headers: { "Content-Type": blob.type } })).catch(() => {});
        }
        if (seq === imgSeq) { im.src = URL.createObjectURL(blob); im.onclick = (ev) => { ev.stopPropagation(); openViewer(im); }; }
      } catch (e) { im.title = "Could not load " + src + ": " + e.message; im.alt = "[image not available: " + src.split("/").pop() + "] " + im.alt; }
    }
  };
  await Promise.all([one(), one(), one()]);
}
function renderMarkdown(md) {                                       // every top-level block remembers which source lines it covers, so the voice can point at it
  const tokens = marked.lexer(md); let line = 0, html = "";
  for (const t of tokens) {
    const n = (t.raw.match(/\n/g) || []).length, one = [t]; one.links = tokens.links;
    const body = t.type === "code" && t.lang === "mermaid" ? `<pre class="mermaid" data-src="${esc(t.text)}">${esc(t.text)}</pre>` : marked.parser(one);
    if (t.type !== "space") html += `<div class="blk" data-l0="${line}" data-l1="${line + n}">${body}</div>`;      // blank lines only move the line counter
    line += n;
  }
  return html;
}
async function drawDiagrams() {
  // Each diagram is drawn with mermaid.render, which builds it in its own off-screen box, so it works even while the Read tab is hidden
  // (drawing inside a hidden box made some diagrams fail and fall back to their text). A failure is shown as text for that diagram only.
  const nodes = [...document.querySelectorAll("#read pre.mermaid:not([data-done])")]; if (!nodes.length) return;
  try {
    mermaidReady = mermaidReady || new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/mermaid/10.9.1/mermaid.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    await mermaidReady;
    mermaid.initialize({ startOnLoad: false, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default", securityLevel: "strict" });
  } catch (_) {                                              // offline or blocked: the diagrams stay as their text
    mermaidReady = null; nodes.forEach((n) => { n.dataset.done = "1"; n.classList.remove("mermaid"); n.title = "The diagram library could not be loaded (offline or blocked), so the diagram is shown as text."; }); return;
  }
  let i = 0;
  for (const n of nodes) {
    n.dataset.done = "1"; const code = n.dataset.src || n.textContent, id = "mmd" + Date.now() + "_" + (i++);
    try { const { svg } = await mermaid.render(id, code); n.innerHTML = svg + '<button class="dfs" aria-label="View the diagram full screen">⛶</button>'; n.classList.add("drawn"); }
    catch (_) { n.classList.remove("mermaid"); n.innerHTML = "<code></code>"; n.firstChild.textContent = code; const junk = document.getElementById("d" + id); if (junk) junk.remove(); }
  }
}
function buildAnchors(a) {                                          // turn -> the block of text it is about (only anchors the app is confident about)
  anchors = a.turns || []; blkOfTurn = [];
  const blocks = [...document.querySelectorAll("#read .blk")], base = a.range ? a.range[0] : 0;
  const find = (ln) => blocks.findIndex((b) => ln >= +b.dataset.l0 && ln <= +b.dataset.l1);
  for (const t of anchors) blkOfTurn[t.n] = t.c >= 0.3 ? find(t.s - base) : -1;
}
async function openEpisode(id) {
  const e = findEp(id); if (!e) return;
  const seq = ++loadSeq; ep = e; LS.set("pp.last", id);
  $("home").classList.add("hidden"); $("episode").classList.remove("hidden");
  $("nowTitle").textContent = e.title; $("nowSub").textContent = (e.engine ? "🎙 " + engName(e.engine) + " · " : "") + e.book.title + " › " + e.chapter.title; $("nowChap").textContent = "";
  $("read").innerHTML = '<p class="muted">Loading the text…</p>'; $("caps").innerHTML = ""; A.pause(); setPlayIcon(false); turns = []; chaps = []; curCap = curBlk = -1;
  $("loading").classList.remove("hidden"); $("loadTxt").className = "muted"; $("loadBar").classList.remove("hidden"); $("loadTxt").textContent = "Loading…"; $("loadBar").value = 0;
  const sib = e.chapter.episodes.filter((x) => x.published), i = sib.findIndex((x) => x.id === e.id);
  const ownV = (e.videos || [])[0], chV = (e.chapter.videos || [])[0], vv = ownV || chV;
  $("btnVideo").classList.toggle("hidden", !vv); $("btnVideo").textContent = ownV ? "🎬 Video" : "🎬 Chapter video";
  $("btnVideo").dataset.video = vv ? vv.url : ""; $("btnVideo").dataset.vtitle = ownV ? e.title : e.chapter.title;
  $("btnPrev").disabled = i <= 0; $("btnNext").disabled = i < 0 || i >= sib.length - 1; $("btnPrev").dataset.to = (sib[i - 1] || {}).id || ""; $("btnNext").dataset.to = (sib[i + 1] || {}).id || "";
  try {
    const [t, md, an] = await Promise.all([getFile(`${e.id}.turns.json`).then((r) => r.json()), getFile(`${e.id}.section.md`).then((r) => r.text()), getFile(`${e.id}.anchors.json`).then((r) => r.json()).catch(() => ({}))]);
    if (seq !== loadSeq) return;
    turns = (t.turns || []).filter((x) => x.text); chaps = t.chapters || [];
    $("read").innerHTML = renderMarkdown(md); buildAnchors(an); drawDiagrams(); loadImages(); renderCaps(); fillJump();
    const got = await audioBlob(e); if (seq !== loadSeq) return;
    if (objUrl) URL.revokeObjectURL(objUrl);
    objUrl = URL.createObjectURL(got.blob); A.src = objUrl; A.playbackRate = +$("speed").value;
    await new Promise((res) => { A.onloadedmetadata = res; setTimeout(res, 4000); });
    const p = +LS.get("pp.pos." + e.id, 0); if (p > 2 && p < (A.duration || 1e9) - 3) A.currentTime = p;
    $("loading").classList.add("hidden");
    diag(got.cached ? "Played from this phone's saved copy." : `Downloaded ${got.mb.toFixed(1)} MB in ${got.secs.toFixed(1)} s (${(got.mb / got.secs).toFixed(1)} MB/s) and saved on this phone.`);
    mediaSession(); tick(true);
  } catch (err) {
    $("loadTxt").className = "err"; $("loadBar").classList.add("hidden");
    $("loadTxt").textContent = (err instanceof TypeError ? "The browser could not read the file (network, or the CORS check). " : "") + err.message;
  }
}
function renderCaps() {
  $("caps").innerHTML = turns.map((t, i) => `<div class="cap ${t.speaker}" data-i="${i}"><div class="sp">${t.speaker === "HOST" ? "HOST" : "EXPERT"}</div>${esc(t.text)}</div>`).join("");
}
function fillJump() { $("jump").innerHTML = '<option value="">Jump to a part…</option>' + chaps.map((c, i) => `<option value="${c[0]}">${esc(c[2])} (${fmt(c[0])})</option>`).join(""); }
$("jump").onchange = () => { if ($("jump").value !== "") { A.currentTime = +$("jump").value; $("jump").value = ""; } };
$("caps").addEventListener("click", (ev) => { const c = ev.target.closest(".cap"); if (c) { A.currentTime = turns[+c.dataset.i].start; A.play(); } });
$("read").addEventListener("click", (ev) => {                       // tap a paragraph: hear what the hosts say about it
  const f = ev.target.closest(".dfs"); if (f) { ev.stopPropagation(); openViewer(f.parentElement.querySelector("svg")); return; }
  const b = ev.target.closest(".blk"); if (!b || ev.target.closest("a")) return;
  const idx = [...$("read").children].indexOf(b), tn = anchors.find((t) => blkOfTurn[t.n] === idx) || anchors.find((t) => blkOfTurn[t.n] > idx);
  const tt = tn && turns.find((x) => x.n === tn.n); if (tt) { A.currentTime = tt.start; A.play(); }
});
["wheel", "touchmove", "pointerdown"].forEach((n) => $("read").addEventListener(n, () => (lastTouch = Date.now()), { passive: true }));
function setPlayIcon(p) { $("play").textContent = p ? "❚❚" : "▶"; }
function tick(jump) {
  const t = A.currentTime || 0, d = A.duration || (ep && ep.duration) || 0;
  $("tNow").textContent = fmt(t); $("tLen").textContent = fmt(d); if (d) $("seek").value = t / d * 1000;
  let i = turns.findIndex((x) => t >= x.start && t < x.end); if (i < 0 && turns.length && t >= turns[turns.length - 1].end) i = turns.length - 1;
  if (i >= 0 && i !== curCap) { const o = $("caps").children[curCap]; if (o) o.classList.remove("on"); curCap = i; const n = $("caps").children[i]; if (n) { n.classList.add("on"); if (!$("caps").classList.contains("hidden")) n.scrollIntoView({ block: "center", behavior: "smooth" }); }
    let b = -1; for (let k = i; k >= 0; k--) { const bl = blkOfTurn[turns[k].n]; if (bl >= 0) { b = bl; break; } }     // the last confident anchor at or before this turn
    if (b !== curBlk) { const o = $("read").children[curBlk]; if (o) o.classList.remove("on"); curBlk = b; const nb = $("read").children[b];
      if (nb) { nb.classList.add("on"); if ($("follow").checked && !$("read").classList.contains("hidden") && Date.now() - lastTouch > 8000) nb.scrollIntoView({ block: nb.offsetHeight > $("read").clientHeight * 0.6 ? "start" : "center", behavior: jump ? "auto" : "smooth" }); } } }
  const ch = chaps.slice().reverse().find((c) => t >= c[0]); if (ch) $("nowChap").textContent = ch[2];
}
A.addEventListener("timeupdate", () => { tick(); if (ep) LS.set("pp.pos." + ep.id, A.currentTime.toFixed(1)); });
A.addEventListener("play", () => setPlayIcon(true)); A.addEventListener("pause", () => setPlayIcon(false));
A.addEventListener("ended", () => { LS.set("pp.pos." + ep.id, 0); const n = $("btnNext").dataset.to; if (n) openEpisode(n); });
$("play").onclick = () => (A.paused ? A.play() : A.pause());
$("b15").onclick = () => (A.currentTime = Math.max(0, A.currentTime - 15)); $("f30").onclick = () => (A.currentTime = Math.min(A.duration || 1e9, A.currentTime + 30));
$("seek").oninput = () => { if (A.duration) A.currentTime = $("seek").value / 1000 * A.duration; };
$("speed").onchange = () => { A.playbackRate = +$("speed").value; LS.set("pp.speed", $("speed").value); };
$("sleep").onchange = () => { clearTimeout(sleepT); const m = +$("sleep").value; if (m) sleepT = setTimeout(() => A.pause(), m * 60000); };
$("follow").checked = LS.get("pp.follow", "1") === "1";
function showCurrent() {                       // bring what is being read now into view, with a short flash (6 Dec 2026)
  if (curBlk < 0 && curCap < 0) { curBlk = -1; curCap = -1; tick(true); }
  lastTouch = 0;                                // a tap on Follow overrides the 8-second pause after scrolling by hand
  const onRead = !$("read").classList.contains("hidden"), n = onRead ? $("read").children[curBlk] : $("caps").children[curCap];
  if (!n) return;
  const far = Math.abs(n.getBoundingClientRect().top) > 2 * window.innerHeight;           // far away: jump at once, near: glide
  n.scrollIntoView({ block: onRead && n.offsetHeight > $("read").clientHeight * 0.6 ? "start" : "center", behavior: far ? "auto" : "smooth" });
  n.classList.remove("flash"); void n.offsetWidth; n.classList.add("flash");
}
$("follow").onchange = () => { LS.set("pp.follow", $("follow").checked ? "1" : "0"); showCurrent(); };   // on or off: jump to the current paragraph
function showTab(t) { if (t === "read") drawDiagrams(); $("read").classList.toggle("hidden", t !== "read"); $("caps").classList.toggle("hidden", t !== "listen"); $("tabRead").classList.toggle("on", t === "read"); $("tabListen").classList.toggle("on", t === "listen"); LS.set("pp.tab", t);
  const el = t === "read" ? $("read").children[curBlk] : $("caps").children[curCap]; if (el) el.scrollIntoView({ block: "center" }); }
$("tabRead").onclick = () => showTab("read"); $("tabListen").onclick = () => showTab("listen");
$("btnMore").onclick = () => { const m = $("more"); m.classList.toggle("hidden"); $("btnMore").setAttribute("aria-expanded", String(!m.classList.contains("hidden"))); };
$("btnPrev").onclick = () => $("btnPrev").dataset.to && openEpisode($("btnPrev").dataset.to); $("btnNext").onclick = () => $("btnNext").dataset.to && openEpisode($("btnNext").dataset.to);
$("btnBack").onclick = () => { A.pause(); $("episode").classList.add("hidden"); $("home").classList.remove("hidden"); if (ep) openCh.add(ep.chapter.id); curBook = ep ? ep.book.id : curBook; renderLibrary(); };
function mediaSession() {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: ep.title, artist: ep.book.title, album: ep.chapter.title });
  navigator.mediaSession.setActionHandler("play", () => A.play()); navigator.mediaSession.setActionHandler("pause", () => A.pause());
  navigator.mediaSession.setActionHandler("seekbackward", () => $("b15").click()); navigator.mediaSession.setActionHandler("seekforward", () => $("f30").click());
}
// ---- a diagram or picture, full screen, with zoom (pinch, wheel, buttons) and drag (6 Dec 2026) ----
const DV = $("dview"), DC = $("dcontent"), Z = { s: 1, x: 0, y: 0 }, PT = new Map();
let pinch0 = null;
function zApply() { DC.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`; }
function zFit() { Z.s = 1; Z.x = 0; Z.y = 0; zApply(); }
function zBy(f, cx, cy) {                                            // zoom by f around the point (cx, cy) of the screen
  const r = DV.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy;
  const s = Math.min(12, Math.max(0.5, Z.s * f)), k = s / Z.s;
  Z.x = cx - (cx - Z.x) * k; Z.y = cy - (cy - Z.y) * k; Z.s = s; zApply();
}
function openViewer(el) {
  if (!el) return;
  const c = el.cloneNode(true); c.removeAttribute("style"); c.removeAttribute("width"); c.removeAttribute("height"); c.onclick = null;
  DC.innerHTML = ""; DC.appendChild(c); DV.classList.remove("hidden"); zFit();
  if (DV.requestFullscreen) DV.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}
function closeViewer() { DV.classList.add("hidden"); DC.innerHTML = ""; if (document.fullscreenElement === DV) document.exitFullscreen().catch(() => {}); }
$("dzi").onclick = () => zBy(1.25); $("dzo").onclick = () => zBy(0.8); $("dzr").onclick = zFit; $("dclose").onclick = closeViewer;
DV.addEventListener("wheel", (ev) => { ev.preventDefault(); zBy(ev.deltaY < 0 ? 1.15 : 0.87, ev.clientX, ev.clientY); }, { passive: false });
DV.addEventListener("dblclick", (ev) => { if (!ev.target.closest(".dctl")) (Z.s > 1.05 ? zFit() : zBy(2, ev.clientX, ev.clientY)); });
$("dstage").addEventListener("pointerdown", (ev) => { $("dstage").setPointerCapture(ev.pointerId); PT.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); pinch0 = null; });
$("dstage").addEventListener("pointermove", (ev) => {
  const p = PT.get(ev.pointerId); if (!p) return;
  if (PT.size === 1) { Z.x += ev.clientX - p.x; Z.y += ev.clientY - p.y; zApply(); }        // one finger: move
  PT.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (PT.size === 2) {                                                                           // two fingers: zoom around their middle
    const [a, b] = [...PT.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (pinch0) zBy(d / pinch0, mx, my);
    pinch0 = d;
  }
});
["pointerup", "pointercancel"].forEach((n) => $("dstage").addEventListener(n, (ev) => { PT.delete(ev.pointerId); pinch0 = null; }));
// ---- video, full screen (Chrome on Android: the video fills the screen and turns to landscape) ----
const V = $("vid");
function playVideo(url, title) {
  if (!url) return;
  A.pause();
  $("vwrap").classList.remove("hidden");
  if (V.dataset.url !== url) { V.src = url; V.dataset.url = url; V.title = title || ""; loadCaptions(url); }
  setVideoSpeed(+LS.get("pp.vspeed", 1) || 1);
  const p = +LS.get("pp.vpos." + url, 0);
  if (p > 2) V.addEventListener("loadedmetadata", () => { if (p < (V.duration || 1e9) - 3) V.currentTime = p; }, { once: true });
  // requested inside the tap itself: a browser only allows full screen as the direct answer to a tap
  const W = $("vwrap");                                    // the box, not the video, so the control bar stays on screen
  const fs = W.requestFullscreen ? W.requestFullscreen({ navigationUI: "hide" }) : null;
  Promise.resolve(fs).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape")).catch(() => {});
  V.play().catch(() => {});
}
function closeVideo() {
  resetZoom(); V.pause(); if (V.dataset.url) LS.set("pp.vpos." + V.dataset.url, (V.currentTime || 0).toFixed(1));
  $("vwrap").classList.add("hidden");
  try { screen.orientation.unlock(); } catch (_) {}
  if (document.fullscreenElement === $("vwrap")) document.exitFullscreen().catch(() => {});
}
V.addEventListener("timeupdate", () => { if (V.dataset.url) LS.set("pp.vpos." + V.dataset.url, (V.currentTime || 0).toFixed(1)); });
V.addEventListener("ended", () => { LS.set("pp.vpos." + V.dataset.url, 0); closeVideo(); });
$("vclose").onclick = closeVideo;
// ---- zoom a paused video: pinch or double-tap, mouse wheel, or the Zoom button; drag to move; play resets ----
function zoomable(video, btn, playBtn) {
  let s = 1, x = 0, y = 0, down = null, lastTap = 0, W = 0, H = 0;
  const pts = new Map();
  const box = video.parentElement, centred = () => getComputedStyle(box).display === "flex";
  // Zoom by making the video larger, not with a CSS transform: a scaled <video> painted black in the desktop browser.
  const apply = () => {
    if (s > 1) {
      if (!W) { W = video.offsetWidth; H = video.offsetHeight; if (!centred()) box.style.height = H + "px"; }
      const mx = (s - 1) * W / 2, my = (s - 1) * H / 2;
      x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
      Object.assign(video.style, { position: "relative", flex: "none", maxWidth: "none", maxHeight: "none",
        width: W * s + "px", height: H * s + "px", left: x - (centred() ? 0 : mx) + "px", top: y - (centred() ? 0 : my) + "px" });
    } else {
      x = y = W = H = 0; box.style.height = "";
      Object.assign(video.style, { position: "", flex: "", maxWidth: "", maxHeight: "", width: "", height: "", left: "", top: "" });
    }
    video.controls = s === 1;                        // the built-in controls would be enlarged with the picture
    btn.textContent = s > 1 ? `\u{1F50D} ${Math.round(s * 10) / 10}×` : "\u{1F50D} Zoom";
    playBtn.classList.toggle("hidden", s === 1);
  };
  const zoomTo = (n, cx, cy) => {                     // keeps the point under the fingers or mouse where it is
    n = Math.max(1, Math.min(4, n));
    const r = video.getBoundingClientRect();
    const px = cx === undefined ? 0 : cx - (r.left + r.width / 2 - x), py = cy === undefined ? 0 : cy - (r.top + r.height / 2 - y);
    x = px - (px - x) * n / s; y = py - (py - y) * n / s; s = n; apply();
  };
  const reset = () => { s = 1; x = y = 0; pts.clear(); apply(); };
  const spread = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  video.addEventListener("pointerdown", (ev) => {
    if (!video.paused) return;
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    down = pts.size === 1 ? { x: ev.clientX, y: ev.clientY } : null;
    if (s > 1 || pts.size === 2) pts.forEach((_, id) => { try { video.setPointerCapture(id); } catch (e) { /* gone */ } });
  });
  video.addEventListener("pointermove", (ev) => {
    const p = pts.get(ev.pointerId); if (!p) return;
    if (pts.size === 2) {
      const a = spread(); p.x = ev.clientX; p.y = ev.clientY; const b = spread();
      x += b.x - a.x; y += b.y - a.y; zoomTo(a.d ? s * b.d / a.d : s, b.x, b.y);
    } else {
      if (s > 1) { x += ev.clientX - p.x; y += ev.clientY - p.y; apply(); }
      p.x = ev.clientX; p.y = ev.clientY;
    }
  });
  video.addEventListener("pointerup", (ev) => {
    pts.delete(ev.pointerId);
    if (!down || !video.paused || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 10) { down = null; return; }
    down = null;
    if (s === 1 && ev.clientY > video.getBoundingClientRect().bottom - 80) return;    // the built-in control strip
    if (Date.now() - lastTap < 300) { zoomTo(s > 1 ? 1 : 2, ev.clientX, ev.clientY); lastTap = 0; } else lastTap = Date.now();
  });
  video.addEventListener("pointercancel", (ev) => { pts.delete(ev.pointerId); down = null; });
  video.addEventListener("dblclick", (ev) => ev.preventDefault());
  video.addEventListener("wheel", (ev) => { if (!video.paused) return; ev.preventDefault(); zoomTo(s * (ev.deltaY < 0 ? 1.2 : 1 / 1.2), ev.clientX, ev.clientY); }, { passive: false });
  video.addEventListener("pause", () => { video.style.touchAction = "none"; });
  video.addEventListener("play", () => { video.style.touchAction = ""; reset(); });
  video.addEventListener("loadstart", reset);
  window.addEventListener("resize", () => { if (s > 1) reset(); });
  btn.onclick = () => { video.pause(); video.style.touchAction = "none"; zoomTo(s >= 3.9 ? 1 : Math.floor(s) + 1); };
  playBtn.onclick = () => video.play();
  apply();
  return reset;
}
const resetZoom = zoomable(V, $("vzoom"), $("vplay"));
// ---- auto-hide: the bar and the close button fade after 3 s of play; a tap, mouse move or key brings them back ----
let vbarTimer = 0;
function showVbar() {
  clearTimeout(vbarTimer); $("vwrap").classList.remove("idle");
  if (!V.paused) vbarTimer = setTimeout(() => {
    if (document.activeElement === $("vspeed")) showVbar(); else $("vwrap").classList.add("idle");
  }, 3000);
}
["pointerdown", "pointermove", "focusin"].forEach((n) => $("vwrap").addEventListener(n, showVbar));
["play", "pause"].forEach((n) => V.addEventListener(n, showVbar));
document.addEventListener("keydown", () => { if (!$("vwrap").classList.contains("hidden")) showVbar(); });
$("vspeed").addEventListener("change", () => $("vspeed").blur());
// ---- video controls: 10 s back / forward, speed, captions ----
function setVideoSpeed(r) { V.defaultPlaybackRate = r; V.playbackRate = r; V.preservesPitch = true; $("vspeed").value = String(r); }
function skipVideo(sec) { V.currentTime = Math.max(0, Math.min(V.duration || 1e9, V.currentTime + sec)); }
$("vback").onclick = () => skipVideo(-10);
$("vfwd").onclick = () => skipVideo(10);
$("vspeed").onchange = () => { setVideoSpeed(+$("vspeed").value); LS.set("pp.vspeed", $("vspeed").value); };
document.addEventListener("keydown", (ev) => {
  if ($("vwrap").classList.contains("hidden") || ev.target === V || ev.target === $("vspeed")) return;   // the video and the list handle their own arrows
  if (ev.key === "ArrowLeft") skipVideo(-10); else if (ev.key === "ArrowRight") skipVideo(10);
});
function showCaptions(on) {
  const t = V.textTracks[V.textTracks.length - 1]; if (t) t.mode = on ? "showing" : "hidden";
  $("vcc").classList.toggle("on", on); $("vcc").setAttribute("aria-pressed", on);
}
async function loadCaptions(url) {                 // captions/<video name>.vtt beside the player; no file, no CC button
  V.querySelectorAll("track").forEach((t) => t.remove()); $("vcc").classList.add("hidden");
  const src = "captions/" + url.split("/").pop().replace(/\.mp4$/i, "") + ".vtt";
  try { if (!(await fetch(src, { method: "HEAD" })).ok) return; } catch (_) { return; }
  if (V.dataset.url !== url) return;
  const t = document.createElement("track"); t.kind = "captions"; t.srclang = "en"; t.label = "English"; t.src = src; V.appendChild(t);
  $("vcc").classList.remove("hidden"); showCaptions(LS.get("pp.vcc", "1") !== "0");
}
$("vcc").onclick = () => { const on = !$("vcc").classList.contains("on"); LS.set("pp.vcc", on ? "1" : "0"); showCaptions(on); };
$("btnVideo").onclick = () => playVideo($("btnVideo").dataset.video, $("btnVideo").dataset.vtitle);
function fsIcon() { const on = !!document.fullscreenElement && document.fullscreenElement !== $("vwrap") && document.fullscreenElement !== DV; document.querySelectorAll(".btnFs").forEach((b) => { b.textContent = on ? "🗗" : "⛶"; b.setAttribute("aria-label", on ? "Leave full screen" : "Full screen"); }); }
// ---- keep the screen on while the player is full screen (Screen Wake Lock, 6 Dec 2026) ----
let wakeLock = null;
async function syncWake() {
  const want = !!document.fullscreenElement && document.visibilityState === "visible";
  try {
    if (want && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });      // Android lets go when the page is hidden
    } else if (!want && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (_) { wakeLock = null; }                                            // refused (battery saver): the screen dims as usual
}
document.addEventListener("visibilitychange", syncWake);                     // back to the player, still full screen: ask again
document.addEventListener("fullscreenchange", syncWake);
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement !== $("vwrap") && !$("vwrap").classList.contains("hidden")) closeVideo();   // Back or swipe left the video's full screen
  if (document.fullscreenElement !== DV && !DV.classList.contains("hidden") && document.fullscreenEnabled) closeViewer();
  fsIcon();
});
document.querySelectorAll(".btnFs").forEach((b) => {
  if (!document.fullscreenEnabled) { b.classList.add("hidden"); return; }                  // where the browser has no full screen for a page
  b.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: "hide" })).catch(() => {});
});
// ---- connect / settings
$("btnConnect").onclick = () => { repo = $("repo").value.trim(); folder = $("folder").value.trim(); token = $("token").value.trim() || token; curRepo = ""; LS.set("pp.wsrepo", ""); LS.set("pp.repo2", repo); LS.set("pp.folder", folder); LS.set("pp.token", token); $("token").value = ""; loadLibrary(); };
$("btnForget").onclick = async () => { LS.del("pp.token"); token = ""; try { await caches.delete("pp-audio"); } catch (_) {} saved = new Set(); $("msg").textContent = "Token and saved episodes removed from this phone."; };
$("btnSettings").onclick = () => $("connect").classList.toggle("hidden");
// The speed list is every 10 percent, 50% to 200%; a speed saved earlier (for example 1.25) moves to the nearest step.
$("speed").value = String(Math.min(2, Math.max(0.5, Math.round((+LS.get("pp.speed", "1") || 1) * 10) / 10))); $("repo").value = repo; $("folder").value = folder; showTab(LS.get("pp.tab", "read"));
loadWorkspaces(); if (DATA || token) loadLibrary(); else $("connect").classList.remove("hidden");

// ---- Always the latest player (19 Dec 2026) ----------------------------------------------------------------------------
// GitHub Pages lets a phone keep index.html for 10 minutes, so an open or home-screen copy could run an old player. This asks for
// index.html fresh (never from the cache), compares the script version it names with the one running, and updates: at once when
// nothing is playing (a new address, so the old cached page is not used again), otherwise a bar offers "Update" so a listen is never cut.
const PLAYER_VERSION = ((document.currentScript && document.currentScript.src) || (document.querySelector('script[src*="app.js"]') || {}).src || "").match(/[?&]v=([0-9a-z]+)/);
async function newerPlayer(fetchFn = fetch) {
  const mine = PLAYER_VERSION && PLAYER_VERSION[1]; if (!mine) return "";
  try {
    const r = await fetchFn("index.html?_=" + Date.now(), { cache: "no-store" }); if (!r.ok) return "";
    const m = (await r.text()).match(/app\.js\?v=([0-9a-z]+)/);
    return m && m[1] !== mine ? m[1] : "";
  } catch (_) { return ""; }
}
function goToPlayer(version, replaceFn = (u) => location.replace(u)) {
  const u = new URL(location.href); u.searchParams.set("_v", version); replaceFn(u.toString());    // a different address: the stale cached copy is not used
}
async function checkPlayerVersion(opts = {}) {
  const v = await newerPlayer(opts.fetchFn); if (!v) return "current";
  const playing = !!(typeof A !== "undefined" && A && !A.paused);
  if (!playing && sessionStorage.getItem("pp.updated") !== v) { try { sessionStorage.setItem("pp.updated", v); } catch (_) {} goToPlayer(v, opts.replaceFn); return "updating"; }
  if (!document.getElementById("updBar")) {
    const bar = document.createElement("div"); bar.id = "updBar";
    bar.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:9999;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 12px;border-radius:10px;background:#3b6ef5;color:#fff;font:14px system-ui";
    bar.innerHTML = '<span>A newer player is ready.</span><button style="border:0;border-radius:8px;padding:6px 12px;font:inherit;font-weight:600">Update</button>';
    bar.querySelector("button").onclick = () => goToPlayer(v, opts.replaceFn); document.body.appendChild(bar);
  }
  return "offered";
}
let lastVersionCheck = Date.now();
checkPlayerVersion();                                                                      // when the page opens
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastVersionCheck > 5 * 60000) { lastVersionCheck = Date.now(); checkPlayerVersion(); } });   // back to the app after a while
