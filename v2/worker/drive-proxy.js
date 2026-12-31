/**
 * Cloudflare Worker: Secure HTTPS Proxy between Public Podcast Player v2 and Private Google Drive.
 *
 * Encrypted Worker Secrets (set via `wrangler secret put`):
 *   - DRIVE_ROOT_FOLDER_ID : Google Drive folder ID shared with the Service Account (Viewer)
 *   - SA_CLIENT_EMAIL      : Service Account email (xxx@project.iam.gserviceaccount.com)
 *   - SA_PRIVATE_KEY       : Service Account PEM private key (PKCS#8)
 *   - PLAYER_ACCESS_KEY    : Bearer secret entered in Player v2 Settings (Mode: Secure Proxy)
 *   - ALLOWED_ORIGIN       : Exact public player origin, e.g. "https://sandeeptulixolo.github.io"
 */

const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
let cachedToken = { token: "", exp: 0 };

function corsHeaders(env, origin) {
  const allowed = env.ALLOWED_ORIGIN || "*";
  const allowOrigin = allowed === "*" ? "*" : (origin === allowed ? origin : allowed);
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Range",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
    "Vary": "Origin",
  };
}

function b64url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new TextEncoder().encode(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function importPemKey(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  const bin = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", bin.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

async function getGoogleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken.token && now < cachedToken.exp - 60) return cachedToken.token;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: env.SA_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const key = await importPemKey(env.SA_PRIVATE_KEY);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claim}`)));
  const jwt = `${header}.${claim}.${b64url(sig)}`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  if (!r.ok) throw new Error("Google token exchange failed: " + r.status);
  const j = await r.json();
  cachedToken = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cachedToken.token;
}

async function findChild(token, parentId, name) {
  const q = `'${parentId.replace(/'/g, "\\'")}' in parents and name = '${name.replace(/'/g, "\\'")}' and trashed = false`;
  const r = await fetch(`${DRIVE_API}?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,size)&pageSize=1&includeItemsFromAllDrives=true&supportsAllDrives=true`, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new Error("Drive lookup failed: " + r.status);
  const j = await r.json();
  return (j.files || [])[0] || null;
}

async function resolvePath(token, rootId, relPath) {
  const segs = relPath.split("/").filter((s) => s && s !== "." && s !== "..");
  let curId = rootId, meta = null;
  for (const s of segs) {
    meta = await findChild(token, curId, s);
    if (!meta) return null;
    curId = meta.id;
  }
  return meta;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = corsHeaders(env, origin);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    // Constant-time-style Bearer check
    const auth = req.headers.get("Authorization") || "";
    if (!env.PLAYER_ACCESS_KEY || auth !== `Bearer ${env.PLAYER_ACCESS_KEY}`) {
      return new Response("Unauthorized", { status: 401, headers: cors });
    }

    const url = new URL(req.url);
    if (!url.pathname.startsWith("/file/")) {
      return new Response("Not Found", { status: 404, headers: cors });
    }
    const relPath = decodeURIComponent(url.pathname.slice("/file/".length));
    try {
      const token = await getGoogleAccessToken(env);
      const file = await resolvePath(token, env.DRIVE_ROOT_FOLDER_ID, relPath);
      if (!file) return new Response("File not found in Drive", { status: 404, headers: cors });

      const headers = { Authorization: "Bearer " + token };
      if (req.headers.get("Range")) headers["Range"] = req.headers.get("Range");

      const upstream = await fetch(`${DRIVE_API}/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`, { headers });
      const outHeaders = new Headers(cors);
      for (const h of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
        if (upstream.headers.has(h)) outHeaders.set(h, upstream.headers.get(h));
      }
      return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
    } catch (e) {
      return new Response("Proxy error: " + e.message, { status: 502, headers: cors });
    }
  },
};
