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
async function getFile(path) {
  if (DATA) { const r = await fetch(DATA.replace(/\/?$/, "/") + path.split("/").map(encodeURIComponent).join("/")); if (!r.ok) throw new Error(r.status + " " + r.statusText + " for " + path); return r; }
  const full = norm((folder ? folder.replace(/^\/+|\/+$/g, "") + "/" : "") + path);                 // the files stay where the app made them, inside the repository
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/${full.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" } });
  if (!r.ok) {
    let why = r.status + " " + r.statusText;
    if (r.status === 401) why += " (the token is wrong or expired)"; else if (r.status === 403) why += " (rate limit, or the token may not read this repository)"; else if (r.status === 404) why += " (not on GitHub yet: push the repository from your PC; or the token cannot see it)";
    throw new Error(why + " for " + path);
  }
  return r;
}
const diag = (t) => { const d = $("diag"); d.classList.remove("hidden"); d.textContent = t; };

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
    $("msg").textContent = ""; diag(`index.json loaded in ${Math.round(performance.now() - t0)} ms from ${DATA || repo}`);
    await refreshSaved(); renderLibrary(); $("connect").classList.add("hidden");
  } catch (e) {
    $("msg").className = "err";
    $("msg").textContent = (e instanceof TypeError ? "The browser could not reach the data (network, or the browser blocked the request: this is the CORS check). " : "") + e.message;
    $("connect").classList.remove("hidden");
  }
}
async function refreshSaved() { saved = new Set(); try { const c = await caches.open("pp-audio"); for (const k of await c.keys()) saved.add(decodeURIComponent(new URL(k.url).pathname.replace("/audio/", ""))); } catch (_) {} }
function depthTag(e) { return e.depth === "essentials" ? '<span class="tag ess">⚡ Essentials</span>' : '<span class="tag">Deep Dive</span>'; }
function secRow(e) {
  const pos = +LS.get("pp.pos." + e.id, 0), done = pos > 0 && e.duration ? Math.min(99, Math.round(pos / e.duration * 100)) : 0;
  const dot = saved.has(e.id) ? "saved" : done ? "part" : e.published ? "pub" : "";
  const meta = e.published ? `${hm(e.duration)}${done ? " · " + done + "% played" : ""}${saved.has(e.id) ? " · saved on this phone" : ""}` : `${hm(e.duration)} · not published yet`;
  return `<button class="sec ${e.published ? "" : "off"}" ${e.published ? `data-ep="${esc(e.id)}"` : "disabled"}><span class="dot ${dot}"></span><span class="t"><b>${esc(e.title)}</b><span class="m">${meta}</span></span>${depthTag(e)}</button>`;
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
    return `<div class="chap ${open ? "open" : ""}" data-chap="${esc(c.id)}"><button class="chead" data-toggle="${esc(c.id)}"><span class="car">▶</span><span class="ct">${esc(c.title)}<span class="cs">${c.episodes.length} sections · ${hm(dur)} · ${pub} published</span></span></button><div class="secs">${eps.map((e) => secRow({ ...e })).join("")}</div></div>`;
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
        if (seq === imgSeq) { im.src = URL.createObjectURL(blob); im.onclick = () => window.open(im.src, "_blank"); }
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
    try { const { svg } = await mermaid.render(id, code); n.innerHTML = svg; n.classList.add("drawn"); }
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
  $("nowTitle").textContent = e.title; $("nowSub").textContent = e.book.title + " › " + e.chapter.title; $("nowChap").textContent = "";
  $("read").innerHTML = '<p class="muted">Loading the text…</p>'; $("caps").innerHTML = ""; A.pause(); setPlayIcon(false); turns = []; chaps = []; curCap = curBlk = -1;
  $("loading").classList.remove("hidden"); $("loadTxt").className = "muted"; $("loadBar").classList.remove("hidden"); $("loadTxt").textContent = "Loading…"; $("loadBar").value = 0;
  const sib = e.chapter.episodes.filter((x) => x.published), i = sib.findIndex((x) => x.id === e.id);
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
$("follow").checked = LS.get("pp.follow", "1") === "1"; $("follow").onchange = () => LS.set("pp.follow", $("follow").checked ? "1" : "0");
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
// ---- connect / settings
$("btnConnect").onclick = () => { repo = $("repo").value.trim(); folder = $("folder").value.trim(); token = $("token").value.trim() || token; LS.set("pp.repo2", repo); LS.set("pp.folder", folder); LS.set("pp.token", token); $("token").value = ""; loadLibrary(); };
$("btnForget").onclick = async () => { LS.del("pp.token"); token = ""; try { await caches.delete("pp-audio"); } catch (_) {} saved = new Set(); $("msg").textContent = "Token and saved episodes removed from this phone."; };
$("btnSettings").onclick = () => $("connect").classList.toggle("hidden");
$("speed").value = LS.get("pp.speed", "1"); $("repo").value = repo; $("folder").value = folder; showTab(LS.get("pp.tab", "read"));
if (DATA || token) loadLibrary(); else $("connect").classList.remove("hidden");
