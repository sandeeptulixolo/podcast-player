"use strict";
const $ = (id) => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  del(k) { try { localStorage.removeItem(k); } catch (_) {} },
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const hm = (s) => { const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; };
const norm = (p) => { const out = []; for (const x of String(p || "").split("/")) { if (x === "..") out.pop(); else if (x && x !== ".") out.push(x); } return out.join("/"); };
const diag = (t) => { const d = $("diag"); d.classList.remove("hidden"); d.textContent = t; };

// ---- Connection modes: local (?data=...), Google Drive OAuth 2.0 ("oauth"), or Secure Proxy ("proxy") ----
const DATA = new URLSearchParams(location.search).get("data");
let mode = LS.get("pp2.mode", "oauth"); // "oauth" | "proxy"
let clientId = LS.get("pp2.clientId", "");
let driveFolder = LS.get("pp2.driveFolder", "");
let subPath = LS.get("pp2.subPath", "");
let proxyUrl = LS.get("pp2.proxyUrl", "");
let proxyKey = LS.get("pp2.proxyKey", "");
let proxyFolder = LS.get("pp2.proxyFolder", "");

// OAuth 2.0 short-lived token (kept in memory + sessionStorage only, never written to disk/localStorage)
let accessToken = "";
let tokenExpiry = 0;
let tokenClient = null;
try {
  accessToken = sessionStorage.getItem("pp2.tok") || "";
  tokenExpiry = +(sessionStorage.getItem("pp2.exp") || 0);
  if (Date.now() > tokenExpiry - 60000) { accessToken = ""; tokenExpiry = 0; }
} catch (_) {}

// Parse a Drive folder URL, raw folder ID, or folder name/path (e.g. "PodcastLibrary/")
function extractFolderSpec(input) {
  const s = (input || "").trim();
  if (!s || s === "/" || s.toLowerCase() === "root") return { type: "id", value: "root" };
  const m = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return { type: "id", value: m[1] };
  // Raw Google Drive folder IDs are typically 25+ URL-safe chars with no slashes or spaces
  if (/^[a-zA-Z0-9_-]{25,}$/.test(s)) return { type: "id", value: s };
  return { type: "path", value: norm(s) };
}

// ---- Google Drive API v3 Secure Path Resolver (with folder-level caching) ----
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const dirCache = new Map(); // folderId -> Map(name -> { id, mimeType, size })
let resolvedRootId = "";
let lib = null, saved = new Set();

function ensureOAuthToken(interactive = false) {
  return new Promise((resolve, reject) => {
    if (accessToken && Date.now() < tokenExpiry - 60000) return resolve(accessToken);
    if (!clientId) return reject(new Error("Enter your Google OAuth Client ID in Settings first."));
    if (!window.google || !google.accounts || !google.accounts.oauth2) {
      return reject(new Error("Google Identity Services script has not loaded yet. Check your internet connection and retry."));
    }
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      callback: (resp) => {
        if (resp.error) return reject(new Error("Google Sign-In failed: " + (resp.error_description || resp.error)));
        accessToken = resp.access_token;
        tokenExpiry = Date.now() + ((+resp.expires_in || 3600) * 1000);
        try { sessionStorage.setItem("pp2.tok", accessToken); sessionStorage.setItem("pp2.exp", String(tokenExpiry)); } catch (_) {}
        resolve(accessToken);
      },
    });
    tokenClient.requestAccessToken({ prompt: interactive ? "consent" : "" });
  });
}

async function driveListChildren(folderId) {
  if (dirCache.has(folderId)) return dirCache.get(folderId);
  const tok = await ensureOAuthToken(false);
  const map = new Map();
  let pageToken = "";
  do {
    const q = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;
    const u = `${DRIVE_API}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,mimeType,size)&pageSize=1000&includeItemsFromAllDrives=true&supportsAllDrives=true${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    const r = await fetch(u, { headers: { Authorization: "Bearer " + tok } });
    if (r.status === 401) { accessToken = ""; tokenExpiry = 0; throw new Error("Google Drive session expired — click Sign in with Google to renew."); }
    if (!r.ok) throw new Error(`Drive API ${r.status} ${r.statusText}`);
    const j = await r.json();
    for (const f of (j.files || [])) map.set(f.name, f);
    pageToken = j.nextPageToken || "";
  } while (pageToken);
  dirCache.set(folderId, map);
  return map;
}

function findChild(children, seg) {
  if (children.has(seg)) return children.get(seg);
  const low = seg.toLowerCase();
  for (const [k, v] of children.entries()) { if (k.toLowerCase() === low) return v; }
  return null;
}

async function resolveRootFolderId() {
  if (resolvedRootId) return resolvedRootId;
  const spec = extractFolderSpec(driveFolder);
  if (spec.type === "id") {
    resolvedRootId = spec.value;
    return resolvedRootId;
  }
  const segs = spec.value.split("/").filter(Boolean);
  let curId = "root";
  for (const seg of segs) {
    const children = await driveListChildren(curId);
    const hit = findChild(children, seg);
    if (!hit || hit.mimeType !== "application/vnd.google-apps.folder") {
      throw new Error(`Folder "${spec.value}" not found in My Drive (missing "${seg}"). Tip: check the folder name or paste its Drive folder link.`);
    }
    curId = hit.id;
  }
  resolvedRootId = curId;
  return resolvedRootId;
}

async function driveResolvePath(relPath, baseFolderId) {
  const rootId = baseFolderId || await resolveRootFolderId();
  const segs = norm(relPath).split("/").filter(Boolean);
  let curId = rootId;
  let lastMeta = { id: curId, mimeType: "application/vnd.google-apps.folder" };
  for (const seg of segs) {
    const children = await driveListChildren(curId);
    const hit = findChild(children, seg);
    if (!hit) throw new Error(`404 Not found in Google Drive: ${relPath} (missing "${seg}")`);
    curId = hit.id;
    lastMeta = hit;
  }
  return lastMeta;
}

// Unified secure file fetcher across Local, Google Drive OAuth, and Secure Proxy
async function getFile(path, inFolder = activeFolder()) {
  const full = norm((inFolder ? inFolder.replace(/^\/+|\/+$/g, "") + "/" : "") + path);
  if (DATA) {
    const r = await fetch(DATA.replace(/\/?$/, "/") + full.split("/").map(encodeURIComponent).join("/"));
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${path}`);
    return r;
  }
  if (mode === "proxy") {
    if (!proxyUrl) throw new Error("Enter your Secure Proxy HTTPS URL in Settings.");
    const u = proxyUrl.replace(/\/?$/, "") + "/file/" + full.split("/").map(encodeURIComponent).join("/");
    const headers = proxyKey ? { Authorization: "Bearer " + proxyKey } : {};
    const r = await fetch(u, { headers });
    if (r.status === 401 || r.status === 403) throw new Error(`${r.status} Unauthorized — check your Proxy Access Key.`);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${path}`);
    return r;
  }
  // mode === "oauth": Google Drive API v3 direct HTTPS
  const meta = await driveResolvePath(full);
  const tok = await ensureOAuthToken(false);
  const r = await fetch(`${DRIVE_API}/${encodeURIComponent(meta.id)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: "Bearer " + tok },
  });
  if (r.status === 401) { accessToken = ""; tokenExpiry = 0; throw new Error("Google Drive session expired — click Sign in with Google."); }
  if (!r.ok) throw new Error(`Drive download ${r.status} ${r.statusText} for ${path}`);
  return r;
}

// ---- Workspaces discovery (supports root index.json OR multi-book workspace subfolders in Drive) ----
let workspaces = [];
let curWsFolder = LS.get("pp2.wsFolder", "");
function activeFolder() { return mode === "proxy" ? (curWsFolder || proxyFolder) : (curWsFolder || subPath); }

async function discoverWorkspaces() {
  workspaces = [];
  if (DATA) { renderWs(); return; }
  if (mode === "proxy") {
    try {
      const u = proxyUrl.replace(/\/?$/, "") + "/workspaces";
      const r = await fetch(u, { headers: proxyKey ? { Authorization: "Bearer " + proxyKey } : {} });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.workspaces)) workspaces = j.workspaces;
      }
    } catch (_) {}
    renderWs();
    return;
  }
  // OAuth mode: inspect root Drive folder for index.json or book subfolders
  if (!accessToken) { renderWs(); return; }
  try {
    const rootId = await resolveRootFolderId();
    const top = await driveListChildren(rootId);
    if (top.has("index.json")) {
      workspaces.push({ name: "Root Podcast Library", folder: "" });
    }
    for (const [name, meta] of top.entries()) {
      if (meta.mimeType !== "application/vnd.google-apps.folder" || name.startsWith("_") || name.startsWith(".")) continue;
      try {
        const sub = await driveListChildren(meta.id);
        if (sub.has("index.json")) workspaces.push({ name, folder: name });
        else if (sub.has("podcast")) workspaces.push({ name, folder: `${name}/podcast` });
        else if (sub.has("book")) {
          const bk = await driveListChildren(sub.get("book").id);
          if (bk.has("podcast")) workspaces.push({ name, folder: `${name}/book/podcast` });
        }
      } catch (_) {}
    }
  } catch (_) {}
  if (subPath && !workspaces.some((w) => w.folder === subPath)) {
    workspaces.unshift({ name: subPath, folder: subPath });
  }
  if (!curWsFolder && workspaces.length) {
    curWsFolder = workspaces[0].folder;
    LS.set("pp2.wsFolder", curWsFolder);
  }
  renderWs();
}

function renderWs() {
  const s = $("ws");
  if (!workspaces.length) { s.classList.add("hidden"); return; }
  s.innerHTML = workspaces.map((w) => `<option value="${esc(w.folder)}">${esc(w.name)}</option>`).join("");
  s.value = workspaces.some((w) => w.folder === activeFolder()) ? activeFolder() : workspaces[0].folder;
  s.classList.remove("hidden");
}
$("ws").onchange = () => {
  curWsFolder = $("ws").value;
  LS.set("pp2.wsFolder", curWsFolder);
  curBook = ""; LS.set("pp2.book", "");
  loadLibrary();
};

// ---- Library: books > chapters > sections ----
let curBook = LS.get("pp2.book", ""), openCh = new Set(JSON.parse(LS.get("pp2.open", "[]")));
const allEps = () => lib.books.flatMap((b) => b.chapters.flatMap((c) => c.episodes.map((e) => ({ ...e, book: b, chapter: c }))));
const findEp = (id) => allEps().find((e) => e.id === id);

async function loadLibrary() {
  $("msg").textContent = "Loading library from Google Drive…"; $("msg").className = "muted";
  try {
    const t0 = performance.now();
    lib = await (await getFile("index.json")).json();
    if (!lib.books) lib = { books: [{ id: "book", title: lib.title || "Library", chapters: lib.chapters || [] }] };
    // In Drive v2, all episodes present in index.json are playable from Drive even if not pushed to GitHub
    for (const b of lib.books) for (const c of b.chapters) for (const e of c.episodes) e.published = true;
    $("msg").textContent = "";
    const srcLabel = DATA ? DATA : (mode === "proxy" ? "Secure Proxy" : "Google Drive (OAuth 2.0)");
    diag(`index.json loaded in ${Math.round(performance.now() - t0)} ms via ${srcLabel}`);
    await refreshSaved();
    renderLibrary();
    $("connect").classList.add("hidden");
  } catch (e) {
    $("msg").className = "err";
    $("msg").textContent = (e instanceof TypeError ? "Network or CORS error while reaching Drive. " : "") + e.message;
    $("connect").classList.remove("hidden");
  }
}

async function refreshSaved() {
  saved = new Set();
  try {
    const c = await caches.open("pp-v2-audio");
    for (const k of await c.keys()) saved.add(decodeURIComponent(new URL(k.url).pathname.replace("/audio/", "")));
  } catch (_) {}
}
function depthTag(e) { return e.depth === "essentials" ? '<span class="tag ess">⚡ Essentials</span>' : '<span class="tag">Deep Dive</span>'; }
const ENGINES = { voicestudio: "VoiceStudio", kokoro: "Kokoro", chirp: "Google Chirp", edge: "Edge", polly: "Amazon Polly", gemini: "Gemini HD" };
function engName(k) { return k ? ENGINES[k] || k.charAt(0).toUpperCase() + k.slice(1) : ""; }
function voiceSummary(eps) {
  const n = {}; eps.forEach((e) => { if (e.engine) n[e.engine] = (n[e.engine] || 0) + 1; });
  const ks = Object.keys(n).sort((a, b) => n[b] - n[a]);
  if (!ks.length) return "";
  return ks.length === 1 ? `🎙 voice: ${engName(ks[0])}` : "🎙 voices: " + ks.map((k) => `${engName(k)} ${n[k]}`).join(" · ");
}
function secRow(e) {
  const pos = +LS.get("pp2.pos." + e.id, 0), done = pos > 0 && e.duration ? Math.min(99, Math.round(pos / e.duration * 100)) : 0;
  const dot = saved.has(e.id) ? "saved" : done ? "part" : "pub";
  const meta = `${hm(e.duration)}${done ? " · " + done + "% played" : ""}${saved.has(e.id) ? " · saved offline" : ""}`;
  const vid = (e.engine ? " · 🎙 " + esc(engName(e.engine)) : "") + (e.videos && e.videos.length ? " · 🎬 video" : "");
  return `<button class="sec" data-ep="${esc(e.id)}"><span class="dot ${dot}"></span><span class="t"><b>${esc(e.title)}</b><span class="m">${meta}${vid}</span></span>${depthTag(e)}</button>`;
}
function chapterVideoRow(c) {
  const v = c.videos && c.videos[0];
  const driveVidPath = `${c.id}/00-chapter.video.content.mp4`;
  if (!v) return "";
  return `<button class="sec vrow" data-video="${esc(v.url)}" data-drive-video="${esc(driveVidPath)}" data-vtitle="${esc(c.title)}"><span class="dot vid"></span><span class="t"><b>🎬 Chapter video</b><span class="m">${v.mb ? v.mb + " MB · " : ""}plays full screen</span></span></button>`;
}
function renderLibrary() {
  if (!lib) return;
  const q = $("q").value.trim().toLowerCase();
  $("q").classList.toggle("hidden", !curBook);
  const book = lib.books.find((b) => b.id === curBook);
  if (!book) {
    $("crumb").innerHTML = 'Library <span class="badgeSec">v2 Drive</span>';
    $("library").innerHTML = lib.books.map((b) => {
      const n = b.chapters.reduce((a, c) => a + c.episodes.length, 0);
      const dur = b.chapters.reduce((a, c) => a + c.episodes.reduce((x, e) => x + e.duration, 0), 0);
      return `<button class="chap" style="display:block;width:100%;padding:0;text-align:left" data-book="${esc(b.id)}"><span class="chead"><span style="font-size:22px">📁</span><span class="ct">${esc(b.title)}<span class="cs">${b.chapters.length} chapters · ${n} sections · ${hm(dur)} of audio</span></span><span class="car">›</span></span></button>`;
    }).join("");
    renderResume(); return;
  }
  $("crumb").innerHTML = `<span style="cursor:pointer;color:var(--mute)" id="crumbLib">Library</span> › ${esc(book.title)}`;
  $("crumbLib").onclick = () => { curBook = ""; LS.set("pp2.book", ""); renderLibrary(); };
  $("library").innerHTML = book.chapters.map((c) => {
    const eps = q ? c.episodes.filter((e) => (e.title + " " + c.title).toLowerCase().includes(q)) : c.episodes;
    if (!eps.length) return "";
    const open = q || openCh.has(c.id), dur = c.episodes.reduce((a, e) => a + e.duration, 0);
    return `<div class="chap ${open ? "open" : ""}" data-chap="${esc(c.id)}"><button class="chead" data-toggle="${esc(c.id)}"><span class="car">▶</span><span class="ct">${esc(c.title)}<span class="cs">${c.episodes.length} sections · ${hm(dur)}</span>${voiceSummary(c.episodes) ? `<span class="cs cv">${esc(voiceSummary(c.episodes))}</span>` : ""}</span></button><div class="secs">${chapterVideoRow(c)}${eps.map((e) => secRow({ ...e })).join("")}</div></div>`;
  }).join("") || '<p class="muted">Nothing matches.</p>';
  renderResume();
}
function renderResume() {
  const le = lib && findEp(LS.get("pp2.last", ""));
  $("resume").innerHTML = le ? `<button class="card primary" style="width:100%;text-align:left" data-ep="${esc(le.id)}">▶ Continue: ${esc(le.title)} · ${fmt(+LS.get("pp2.pos." + le.id, 0))}</button>` : "";
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-book]"); if (b) { curBook = b.dataset.book; LS.set("pp2.book", curBook); renderLibrary(); return; }
  const t = ev.target.closest("[data-toggle]"); if (t) { const id = t.dataset.toggle; openCh.has(id) ? openCh.delete(id) : openCh.add(id); LS.set("pp2.open", JSON.stringify([...openCh])); renderLibrary(); return; }
  const v = ev.target.closest("[data-video]"); if (v) { playVideo(v.dataset.video, v.dataset.vtitle || "", v.dataset.driveVideo || ""); return; }
  const e = ev.target.closest("[data-ep]"); if (e) openEpisode(e.dataset.ep);
});
$("q").addEventListener("input", renderLibrary);

// ---- Audio playback, captions, and synced source document ----
const A = new Audio(); A.preload = "auto";
let ep = null, turns = [], chaps = [], objUrl = "", sleepT = 0, curCap = -1, curBlk = -1, loadSeq = 0, anchors = [], blkOfTurn = [], lastTouch = 0, mermaidReady = null;

async function audioBlob(e) {
  const key = new Request("https://pp2.local/audio/" + encodeURIComponent(activeFolder() + "/" + e.id));
  const c = await caches.open("pp-v2-audio");
  const hit = await c.match(key);
  if (hit) return { blob: await hit.blob(), cached: true };
  const r = await getFile(`${e.id}.m4a`);
  const total = e.bytes || +r.headers.get("content-length") || 0;
  const rd = r.body.getReader(), parts = []; let got = 0; const t0 = performance.now();
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    parts.push(value); got += value.length;
    $("loadBar").value = total ? got / total * 100 : 0;
    $("loadTxt").textContent = `Downloading from Drive… ${(got / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB`;
  }
  const blob = new Blob(parts, { type: "audio/mp4" });
  try { await c.put(key, new Response(blob, { headers: { "Content-Type": "audio/mp4" } })); saved.add(e.id); } catch (_) {}
  return { blob, cached: false, secs: (performance.now() - t0) / 1000, mb: got / 1e6 };
}

marked.use({ renderer: { image(href, title, text) { href = typeof href === "object" && href ? href.href : href; text = typeof href === "object" ? "" : text; return `<img data-src="${esc(href || "")}" alt="${esc(text || "")}">`; } } });
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" };
let imgSeq = 0;
async function loadImages() {
  const seq = ++imgSeq, imgs = [...document.querySelectorAll("#read img[data-src]")];
  const c = await caches.open("pp-v2-img").catch(() => null);
  let next = 0;
  const one = async () => {
    while (next < imgs.length && seq === imgSeq) {
      const im = imgs[next++], src = im.dataset.src; im.removeAttribute("data-src");
      if (!src || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) { im.alt = "[external image not loaded] " + im.alt; continue; }
      const key = new Request("https://pp2.local/img/" + encodeURIComponent(src));
      try {
        let blob; const hit = c && await c.match(key);
        if (hit) blob = await hit.blob();
        else {
          const r = await getFile("../" + src.replace(/^\.?\//, ""));
          blob = new Blob([await r.arrayBuffer()], { type: MIME[(src.split(".").pop() || "").toLowerCase()] || "image/png" });
          if (c) c.put(key, new Response(blob, { headers: { "Content-Type": blob.type } })).catch(() => {});
        }
        if (seq === imgSeq) { im.src = URL.createObjectURL(blob); im.onclick = (ev) => { ev.stopPropagation(); openViewer(im); }; }
      } catch (e) { im.alt = "[image unavailable: " + src.split("/").pop() + "] " + im.alt; }
    }
  };
  await Promise.all([one(), one(), one()]);
}
function renderMarkdown(md) {
  const tokens = marked.lexer(md); let line = 0, html = "";
  for (const t of tokens) {
    const n = (t.raw.match(/\n/g) || []).length, one = [t]; one.links = tokens.links;
    const body = t.type === "code" && t.lang === "mermaid" ? `<pre class="mermaid" data-src="${esc(t.text)}">${esc(t.text)}</pre>` : marked.parser(one);
    if (t.type !== "space") html += `<div class="blk" data-l0="${line}" data-l1="${line + n}">${body}</div>`;
    line += n;
  }
  return html;
}
async function drawDiagrams() {
  const nodes = [...document.querySelectorAll("#read pre.mermaid:not([data-done])")]; if (!nodes.length) return;
  try {
    mermaidReady = mermaidReady || new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/mermaid/10.9.1/mermaid.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    await mermaidReady;
    mermaid.initialize({ startOnLoad: false, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default", securityLevel: "strict" });
  } catch (_) {
    mermaidReady = null; nodes.forEach((n) => { n.dataset.done = "1"; n.classList.remove("mermaid"); }); return;
  }
  let i = 0;
  for (const n of nodes) {
    n.dataset.done = "1"; const code = n.dataset.src || n.textContent, id = "mmd" + Date.now() + "_" + (i++);
    try { const { svg } = await mermaid.render(id, code); n.innerHTML = svg + '<button class="dfs" aria-label="View diagram full screen">⛶</button>'; n.classList.add("drawn"); }
    catch (_) { n.classList.remove("mermaid"); n.innerHTML = "<code></code>"; n.firstChild.textContent = code; const junk = document.getElementById("d" + id); if (junk) junk.remove(); }
  }
}
function buildAnchors(a) {
  anchors = a.turns || []; blkOfTurn = [];
  const blocks = [...document.querySelectorAll("#read .blk")], base = a.range ? a.range[0] : 0;
  const find = (ln) => blocks.findIndex((b) => ln >= +b.dataset.l0 && ln <= +b.dataset.l1);
  for (const t of anchors) blkOfTurn[t.n] = t.c >= 0.3 ? find(t.s - base) : -1;
}
async function openEpisode(id) {
  const e = findEp(id); if (!e) return;
  const seq = ++loadSeq; ep = e; LS.set("pp2.last", id);
  $("home").classList.add("hidden"); $("episode").classList.remove("hidden");
  $("nowTitle").textContent = e.title; $("nowSub").textContent = (e.engine ? "🎙 " + engName(e.engine) + " · " : "") + e.book.title + " › " + e.chapter.title; $("nowChap").textContent = "";
  $("read").innerHTML = '<p class="muted">Loading text from Drive…</p>'; $("caps").innerHTML = ""; A.pause(); setPlayIcon(false); turns = []; chaps = []; curCap = curBlk = -1;
  $("loading").classList.remove("hidden"); $("loadTxt").className = "muted"; $("loadBar").classList.remove("hidden"); $("loadTxt").textContent = "Loading…"; $("loadBar").value = 0;
  const sib = e.chapter.episodes, i = sib.findIndex((x) => x.id === e.id);
  const ownV = (e.videos || [])[0], chV = (e.chapter.videos || [])[0], vv = ownV || chV;
  $("btnVideo").classList.toggle("hidden", !vv); $("btnVideo").textContent = ownV ? "🎬 Video" : "🎬 Chapter video";
  $("btnVideo").dataset.video = vv ? vv.url : ""; $("btnVideo").dataset.vtitle = ownV ? e.title : e.chapter.title;
  $("btnPrev").disabled = i <= 0; $("btnNext").disabled = i < 0 || i >= sib.length - 1;
  $("btnPrev").dataset.to = (sib[i - 1] || {}).id || ""; $("btnNext").dataset.to = (sib[i + 1] || {}).id || "";
  try {
    const [t, md, an] = await Promise.all([
      getFile(`${e.id}.turns.json`).then((r) => r.json()).catch(() => ({ turns: [], chapters: [] })),
      getFile(`${e.id}.section.md`).then((r) => r.text()).catch(() => ""),
      getFile(`${e.id}.anchors.json`).then((r) => r.json()).catch(() => ({})),
    ]);
    if (seq !== loadSeq) return;
    turns = (t.turns || []).filter((x) => x.text); chaps = t.chapters || [];
    $("read").innerHTML = md ? renderMarkdown(md) : '<p class="muted">Audio-only episode (no .section.md found).</p>';
    buildAnchors(an); drawDiagrams(); loadImages(); renderCaps(); fillJump();
    const got = await audioBlob(e); if (seq !== loadSeq) return;
    if (objUrl) URL.revokeObjectURL(objUrl);
    objUrl = URL.createObjectURL(got.blob); A.src = objUrl; A.playbackRate = +$("speed").value;
    await new Promise((res) => { A.onloadedmetadata = res; setTimeout(res, 4000); });
    const p = +LS.get("pp2.pos." + e.id, 0); if (p > 2 && p < (A.duration || 1e9) - 3) A.currentTime = p;
    $("loading").classList.add("hidden");
    diag(got.cached ? "Played from offline browser cache." : `Downloaded ${got.mb.toFixed(1)} MB in ${got.secs.toFixed(1)} s (${(got.mb / got.secs).toFixed(1)} MB/s) from Drive & cached.`);
    mediaSession(); tick(true);
  } catch (err) {
    $("loadTxt").className = "err"; $("loadBar").classList.add("hidden");
    $("loadTxt").textContent = (err instanceof TypeError ? "Network/CORS error. " : "") + err.message;
  }
}

function renderCaps() { $("caps").innerHTML = turns.map((t, i) => `<div class="cap ${t.speaker}" data-i="${i}"><div class="sp">${t.speaker === "HOST" ? "HOST" : "EXPERT"}</div>${esc(t.text)}</div>`).join(""); }
function fillJump() { $("jump").innerHTML = '<option value="">Jump to a part…</option>' + chaps.map((c) => `<option value="${c[0]}">${esc(c[2])} (${fmt(c[0])})</option>`).join(""); }
$("jump").onchange = () => { if ($("jump").value !== "") { A.currentTime = +$("jump").value; $("jump").value = ""; } };
$("caps").addEventListener("click", (ev) => { const c = ev.target.closest(".cap"); if (c) { A.currentTime = turns[+c.dataset.i].start; A.play(); } });
$("read").addEventListener("click", (ev) => {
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
  if (i >= 0 && i !== curCap) {
    const o = $("caps").children[curCap]; if (o) o.classList.remove("on"); curCap = i;
    const n = $("caps").children[i]; if (n) { n.classList.add("on"); if (!$("caps").classList.contains("hidden")) n.scrollIntoView({ block: "center", behavior: "smooth" }); }
    let b = -1; for (let k = i; k >= 0; k--) { const bl = blkOfTurn[turns[k].n]; if (bl >= 0) { b = bl; break; } }
    if (b !== curBlk) {
      const o = $("read").children[curBlk]; if (o) o.classList.remove("on"); curBlk = b;
      const nb = $("read").children[b];
      if (nb) { nb.classList.add("on"); if ($("follow").checked && !$("read").classList.contains("hidden") && Date.now() - lastTouch > 8000) nb.scrollIntoView({ block: nb.offsetHeight > $("read").clientHeight * 0.6 ? "start" : "center", behavior: jump ? "auto" : "smooth" }); }
    }
  }
  const ch = chaps.slice().reverse().find((c) => t >= c[0]); if (ch) $("nowChap").textContent = ch[2];
}
A.addEventListener("timeupdate", () => { tick(); if (ep) LS.set("pp2.pos." + ep.id, A.currentTime.toFixed(1)); });
A.addEventListener("play", () => setPlayIcon(true)); A.addEventListener("pause", () => setPlayIcon(false));
A.addEventListener("ended", () => { LS.set("pp2.pos." + ep.id, 0); const n = $("btnNext").dataset.to; if (n) openEpisode(n); });
$("play").onclick = () => (A.paused ? A.play() : A.pause());
$("b15").onclick = () => (A.currentTime = Math.max(0, A.currentTime - 15));
$("f30").onclick = () => (A.currentTime = Math.min(A.duration || 1e9, A.currentTime + 30));
$("seek").oninput = () => { if (A.duration) A.currentTime = $("seek").value / 1000 * A.duration; };
$("speed").onchange = () => { A.playbackRate = +$("speed").value; LS.set("pp2.speed", $("speed").value); };
$("sleep").onchange = () => { clearTimeout(sleepT); const m = +$("sleep").value; if (m) sleepT = setTimeout(() => A.pause(), m * 60000); };
$("follow").checked = LS.get("pp2.follow", "1") === "1";
function showCurrent() {
  if (curBlk < 0 && curCap < 0) { curBlk = -1; curCap = -1; tick(true); }
  lastTouch = 0;
  const onRead = !$("read").classList.contains("hidden"), n = onRead ? $("read").children[curBlk] : $("caps").children[curCap];
  if (!n) return;
  const far = Math.abs(n.getBoundingClientRect().top) > 2 * window.innerHeight;
  n.scrollIntoView({ block: onRead && n.offsetHeight > $("read").clientHeight * 0.6 ? "start" : "center", behavior: far ? "auto" : "smooth" });
  n.classList.remove("flash"); void n.offsetWidth; n.classList.add("flash");
}
$("follow").onchange = () => { LS.set("pp2.follow", $("follow").checked ? "1" : "0"); showCurrent(); };
function showTab(t) {
  if (t === "read") drawDiagrams();
  $("read").classList.toggle("hidden", t !== "read"); $("caps").classList.toggle("hidden", t !== "listen");
  $("tabRead").classList.toggle("on", t === "read"); $("tabListen").classList.toggle("on", t === "listen");
  LS.set("pp2.tab", t);
  const el = t === "read" ? $("read").children[curBlk] : $("caps").children[curCap]; if (el) el.scrollIntoView({ block: "center" });
}
$("tabRead").onclick = () => showTab("read"); $("tabListen").onclick = () => showTab("listen");
$("btnMore").onclick = () => { const m = $("more"); m.classList.toggle("hidden"); $("btnMore").setAttribute("aria-expanded", String(!m.classList.contains("hidden"))); };
$("btnPrev").onclick = () => $("btnPrev").dataset.to && openEpisode($("btnPrev").dataset.to);
$("btnNext").onclick = () => $("btnNext").dataset.to && openEpisode($("btnNext").dataset.to);
$("btnBack").onclick = () => { A.pause(); $("episode").classList.add("hidden"); $("home").classList.remove("hidden"); if (ep) openCh.add(ep.chapter.id); curBook = ep ? ep.book.id : curBook; renderLibrary(); };
function mediaSession() {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: ep.title, artist: ep.book.title, album: ep.chapter.title });
  navigator.mediaSession.setActionHandler("play", () => A.play()); navigator.mediaSession.setActionHandler("pause", () => A.pause());
  navigator.mediaSession.setActionHandler("seekbackward", () => $("b15").click()); navigator.mediaSession.setActionHandler("seekforward", () => $("f30").click());
}

// ---- Full-screen diagram viewer ----
const DV = $("dview"), DC = $("dcontent"), Z = { s: 1, x: 0, y: 0 }, PT = new Map(); let pinch0 = null;
function zApply() { DC.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`; }
function zFit() { Z.s = 1; Z.x = 0; Z.y = 0; zApply(); }
function zBy(f, cx, cy) { const r = DV.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy; const s = Math.min(12, Math.max(0.5, Z.s * f)), k = s / Z.s; Z.x = cx - (cx - Z.x) * k; Z.y = cy - (cy - Z.y) * k; Z.s = s; zApply(); }
function openViewer(el) { if (!el) return; const c = el.cloneNode(true); c.removeAttribute("style"); c.removeAttribute("width"); c.removeAttribute("height"); c.onclick = null; DC.innerHTML = ""; DC.appendChild(c); DV.classList.remove("hidden"); zFit(); if (DV.requestFullscreen) DV.requestFullscreen({ navigationUI: "hide" }).catch(() => {}); }
function closeViewer() { DV.classList.add("hidden"); DC.innerHTML = ""; if (document.fullscreenElement === DV) document.exitFullscreen().catch(() => {}); }
$("dzi").onclick = () => zBy(1.25); $("dzo").onclick = () => zBy(0.8); $("dzr").onclick = zFit; $("dclose").onclick = closeViewer;
DV.addEventListener("wheel", (ev) => { ev.preventDefault(); zBy(ev.deltaY < 0 ? 1.15 : 0.87, ev.clientX, ev.clientY); }, { passive: false });
DV.addEventListener("dblclick", (ev) => { if (!ev.target.closest(".dctl")) (Z.s > 1.05 ? zFit() : zBy(2, ev.clientX, ev.clientY)); });
$("dstage").addEventListener("pointerdown", (ev) => { $("dstage").setPointerCapture(ev.pointerId); PT.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); pinch0 = null; });
$("dstage").addEventListener("pointermove", (ev) => { const p = PT.get(ev.pointerId); if (!p) return; if (PT.size === 1) { Z.x += ev.clientX - p.x; Z.y += ev.clientY - p.y; zApply(); } PT.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); if (PT.size === 2) { const [a, b] = [...PT.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; if (pinch0) zBy(d / pinch0, mx, my); pinch0 = d; } });
["pointerup", "pointercancel"].forEach((n) => $("dstage").addEventListener(n, (ev) => { PT.delete(ev.pointerId); pinch0 = null; }));

// ---- Full-screen video player ----
const V = $("vid");
function playVideo(url, title) {
  if (!url) return;
  A.pause(); $("vwrap").classList.remove("hidden");
  if (V.dataset.url !== url) { V.src = url; V.dataset.url = url; V.title = title || ""; }
  setVideoSpeed(+LS.get("pp2.vspeed", 1) || 1);
  const p = +LS.get("pp2.vpos." + url, 0);
  if (p > 2) V.addEventListener("loadedmetadata", () => { if (p < (V.duration || 1e9) - 3) V.currentTime = p; }, { once: true });
  const W = $("vwrap");
  const fs = W.requestFullscreen ? W.requestFullscreen({ navigationUI: "hide" }) : null;
  Promise.resolve(fs).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape")).catch(() => {});
  V.play().catch(() => {});
}
function closeVideo() { V.pause(); if (V.dataset.url) LS.set("pp2.vpos." + V.dataset.url, (V.currentTime || 0).toFixed(1)); $("vwrap").classList.add("hidden"); try { screen.orientation.unlock(); } catch (_) {} if (document.fullscreenElement === $("vwrap")) document.exitFullscreen().catch(() => {}); }
V.addEventListener("timeupdate", () => { if (V.dataset.url) LS.set("pp2.vpos." + V.dataset.url, (V.currentTime || 0).toFixed(1)); });
V.addEventListener("ended", () => { LS.set("pp2.vpos." + V.dataset.url, 0); closeVideo(); });
$("vclose").onclick = closeVideo;
function setVideoSpeed(r) { V.defaultPlaybackRate = r; V.playbackRate = r; V.preservesPitch = true; $("vspeed").value = String(r); }
function skipVideo(sec) { V.currentTime = Math.max(0, Math.min(V.duration || 1e9, V.currentTime + sec)); }
$("vback").onclick = () => skipVideo(-10); $("vfwd").onclick = () => skipVideo(10);
$("vspeed").onchange = () => { setVideoSpeed(+$("vspeed").value); LS.set("pp2.vspeed", $("vspeed").value); };
$("btnVideo").onclick = () => playVideo($("btnVideo").dataset.video, $("btnVideo").dataset.vtitle);

// ---- Wake Lock & Fullscreen ----
let wakeLock = null;
async function syncWake() {
  const want = !!document.fullscreenElement && document.visibilityState === "visible";
  try {
    if (want && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); }
    else if (!want && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (_) { wakeLock = null; }
}
document.addEventListener("visibilitychange", syncWake);
document.addEventListener("fullscreenchange", () => {
  syncWake();
  if (document.fullscreenElement !== $("vwrap") && !$("vwrap").classList.contains("hidden")) closeVideo();
  if (document.fullscreenElement !== DV && !DV.classList.contains("hidden") && document.fullscreenEnabled) closeViewer();
});
document.querySelectorAll(".btnFs").forEach((b) => {
  if (!document.fullscreenEnabled) { b.classList.add("hidden"); return; }
  b.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: "hide" })).catch(() => {});
});

// ---- Settings & Secure Channel Switching ----
function setModeUI(m) {
  mode = m; LS.set("pp2.mode", mode);
  $("modeOAuth").classList.toggle("on", mode === "oauth");
  $("modeProxy").classList.toggle("on", mode === "proxy");
  $("paneOAuth").classList.toggle("hidden", mode !== "oauth");
  $("paneProxy").classList.toggle("hidden", mode !== "proxy");
}
$("modeOAuth").onclick = () => setModeUI("oauth");
$("modeProxy").onclick = () => setModeUI("proxy");
$("btnSettings").onclick = () => $("connect").classList.toggle("hidden");

$("btnSignIn").onclick = async () => {
  clientId = $("clientId").value.trim();
  driveFolder = $("driveFolder").value.trim();
  subPath = $("subPath").value.trim();
  curWsFolder = subPath;
  LS.set("pp2.clientId", clientId); LS.set("pp2.driveFolder", driveFolder); LS.set("pp2.subPath", subPath); LS.set("pp2.wsFolder", curWsFolder);
  dirCache.clear(); resolvedRootId = "";
  try {
    $("msg").textContent = "Opening secure Google Sign-In…"; $("msg").className = "muted";
    await ensureOAuthToken(true);
    await discoverWorkspaces();
    await loadLibrary();
  } catch (e) {
    $("msg").className = "err"; $("msg").textContent = e.message;
  }
};

$("btnForgetOAuth").onclick = async () => {
  if (accessToken && window.google && google.accounts && google.accounts.oauth2) {
    try { google.accounts.oauth2.revoke(accessToken); } catch (_) {}
  }
  accessToken = ""; tokenExpiry = 0; dirCache.clear(); resolvedRootId = "";
  try { sessionStorage.removeItem("pp2.tok"); sessionStorage.removeItem("pp2.exp"); await caches.delete("pp-v2-audio"); await caches.delete("pp-v2-img"); } catch (_) {}
  saved = new Set(); $("msg").className = "muted"; $("msg").textContent = "Signed out of Google Drive and cleared offline cache.";
};

$("btnProxyConnect").onclick = async () => {
  proxyUrl = $("proxyUrl").value.trim();
  proxyKey = $("proxyKey").value.trim() || proxyKey;
  proxyFolder = $("proxyFolder").value.trim();
  curWsFolder = proxyFolder;
  LS.set("pp2.proxyUrl", proxyUrl); LS.set("pp2.proxyKey", proxyKey); LS.set("pp2.proxyFolder", proxyFolder); LS.set("pp2.wsFolder", curWsFolder);
  $("proxyKey").value = "";
  await discoverWorkspaces();
  await loadLibrary();
};

$("btnForgetProxy").onclick = async () => {
  LS.del("pp2.proxyKey"); proxyKey = "";
  try { await caches.delete("pp-v2-audio"); await caches.delete("pp-v2-img"); } catch (_) {}
  saved = new Set(); $("msg").className = "muted"; $("msg").textContent = "Proxy access key and offline cache removed.";
};

// Init UI
$("speed").value = String(Math.min(2, Math.max(0.5, Math.round((+LS.get("pp2.speed", "1") || 1) * 10) / 10)));
$("clientId").value = clientId; $("driveFolder").value = driveFolder; $("subPath").value = subPath;
$("proxyUrl").value = proxyUrl; $("proxyFolder").value = proxyFolder;
setModeUI(mode);
showTab(LS.get("pp2.tab", "read"));

if (DATA) {
  loadLibrary();
} else if (mode === "proxy" && proxyUrl && proxyKey) {
  discoverWorkspaces().then(loadLibrary);
} else if (mode === "oauth" && clientId && driveFolder && accessToken) {
  discoverWorkspaces().then(loadLibrary);
} else {
  $("connect").classList.remove("hidden");
}
