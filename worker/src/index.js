const MESSAGES_PATH = "/api/messages";
const PHOTOS_PATH = "/api/photos";
const PHOTO_CONFIRM_PATH = "/api/photos/confirm";
const PHOTO_RENAME_PATH = "/api/photos/rename";
const PHOTO_FILE_PREFIX = "/api/photos/file/";
const PLACES_PATH = "/api/places";
const WISHES_PATH = "/api/wishes";
const WISH_CHECK_PATH = "/api/wishes/check";
const WISH_ALLOWANCE_PATH = "/api/wishes/allowance";
const PINS_PATH = "/api/pins";
const PIN_RESTORE_PATH = "/api/pins/restore";
const PIN_HIDDEN_PATH = "/api/pins/hidden";
const FOOD_PATH = "/api/food";
const FOOD_UPDATE_PATH = "/api/food/update";
const FOOD_PHOTOS_PATH = "/api/food/photos";
const FOOD_FILE_PREFIX = "/api/food/file/";
const FEEDBACK_PATH = "/api/feedback";
const FEEDBACK_CHECK_PATH = "/api/feedback/check";
const PACKING_PATH = "/api/packing";
const PACKING_UPDATE_PATH = "/api/packing/update";
const TRIP_NOTES_PATH = "/api/trip-notes";
const SHELF_PATH = "/api/shelf";
const SHELF_UPDATE_PATH = "/api/shelf/update";
const SHELF_COVER_PATH = "/api/shelf/cover";
const SHELF_FILE_PREFIX = "/api/shelf/file/";
const LAYOUT_PATH = "/api/layout";
const HOME_THEME_PATH = "/api/home-theme";
const HOME_THEME_PHOTO_PATH = "/api/home-theme/photo";
const HOME_THEME_FILE_PREFIX = "/api/home-theme/file/";
const TRIP_NOTE_PHOTOS_PATH = "/api/trip-notes/photos";
const TRIP_NOTE_FILE_PREFIX = "/api/trip-notes/file/";
const SESSION_PATH = "/api/session";
const LOGIN_PATH = "/api/login";
const ACCESS_CERTS_TTL_MS = 60 * 60 * 1000;

const MAX_AUTHOR_LENGTH = 50;
const MAX_CONTENT_LENGTH = 5000;
const MAX_MOOD_LENGTH = 32;
const MAX_TITLE_LENGTH = 30;
const MAX_BODY_LENGTH = 65536; // 5000 Chinese characters are ~15 KB as UTF-8 JSON
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_PLACE_LENGTH = 50;
const MAX_PHOTO_NAME_LENGTH = 120;
const MAX_PHOTOS_PER_UPLOAD = 20; // photos uploaded together for one address and confirmed on the map in one go
const MAX_FEEDBACK_LENGTH = 500;
const MAX_FEEDBACK_REASON_LENGTH = 100;
const MAX_FEEDBACK_DONE_NOTE_LENGTH = 200;
const FEEDBACK_TYPES = ["bug", "feature", "other"];

const PHOTO_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif"
};

// Places that already have a page or photos in the static site (assets/<folder>/).
// Photos uploaded with one of these addresses skip the "pick a spot on the map" step.
const STATIC_PLACE_ALIASES = [
  ["上海", "shanghai"],
  ["香港", "hongkong", "hong kong"],
  ["深圳", "shenzhen"],
  ["苏州", "suzhou"]
];

function getAllowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "https://luludeng.space")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };

  if (origin && getAllowedOrigins(env).includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function json(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(request, env)
    }
  });
}

function isOriginAllowed(request, env) {
  const origin = request.headers.get("Origin");
  return !origin || getAllowedOrigins(env).includes(origin);
}

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/* ---------- Cloudflare Access ---------- */

// Cloudflare Access sits in front of this Worker and only lets the allowed emails through.
// The Worker still verifies the signed token Access adds to every request, so a misconfigured
// Access application (or a request that reaches the Worker another way) fails closed.

let accessCerts = { teamDomain: "", keys: [], fetchedAt: 0 };

function listSetting(value) {
  return String(value || "")
    .split(",")
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

function teamDomainOf(env) {
  return String(env.ACCESS_TEAM_DOMAIN || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

function base64UrlToBytes(value) {
  let base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

async function getAccessKeys(teamDomain, forceRefresh = false) {
  const fresh = accessCerts.teamDomain === teamDomain && Date.now() - accessCerts.fetchedAt < ACCESS_CERTS_TTL_MS;
  if (fresh && !forceRefresh) return accessCerts.keys;

  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`Access certs request failed: ${response.status}`);
  const { keys } = await response.json();
  accessCerts = { teamDomain, keys: Array.isArray(keys) ? keys : [], fetchedAt: Date.now() };
  return accessCerts.keys;
}

async function verifyAccess(request, env) {
  if (env.ACCESS_DISABLED === "true") return { email: "local-dev" };

  const teamDomain = teamDomainOf(env);
  const audiences = listSetting(env.ACCESS_AUD);
  const allowedEmails = listSetting(env.ALLOWED_EMAILS);
  if (!teamDomain || !audiences.length || !allowedEmails.length) {
    console.error("Access is not configured: set ACCESS_TEAM_DOMAIN, ACCESS_AUD and ALLOWED_EMAILS");
    return null;
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const parts = token ? token.split(".") : [];
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !header.kid) return null;

  let jwk = (await getAccessKeys(teamDomain)).find(key => key.kid === header.kid);
  if (!jwk) jwk = (await getAccessKeys(teamDomain, true)).find(key => key.kid === header.kid);
  if (!jwk) return null;

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signatureValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!signatureValid) return null;

  const now = Math.floor(Date.now() / 1000);
  const tokenAudiences = (Array.isArray(payload.aud) ? payload.aud : [payload.aud]).map(item => String(item).toLowerCase());
  const email = String(payload.email || "").toLowerCase();
  if (payload.iss !== `https://${teamDomain}`) return null;
  if (!tokenAudiences.some(item => audiences.includes(item))) return null;
  if (typeof payload.exp !== "number" || payload.exp < now) return null;
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return null;
  if (!allowedEmails.includes(email)) return null;

  return { email };
}

function loginRedirect(env, url) {
  const allowedOrigins = getAllowedOrigins(env);
  const fallback = `${allowedOrigins[0] || "https://luludeng.space"}/`;
  let target;
  try {
    target = new URL(url.searchParams.get("return") || fallback);
  } catch {
    target = new URL(fallback);
  }
  if (!allowedOrigins.includes(target.origin)) target = new URL(fallback);
  return new Response(null, { status: 302, headers: { Location: target.href, "Cache-Control": "no-store" } });
}

function normalizePlace(value) {
  return String(value || "").toLowerCase().replace(/[\s\-_.,，。/\\]+/g, "");
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > MAX_BODY_LENGTH) {
    throw new Error("BODY_TOO_LARGE");
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_LENGTH) {
    throw new Error("BODY_TOO_LARGE");
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("INVALID_JSON");
  }
}

function jsonBodyError(request, env, error) {
  if (error.message === "BODY_TOO_LARGE") {
    return json(request, env, { error: "请求内容过大" }, 413);
  }
  return json(request, env, { error: "请求必须是有效的 JSON" }, 400);
}

/* ---------- messages ---------- */

async function listMessages(request, env) {
  const result = await env.DB.prepare(`
    SELECT id, author, content, created_at, mood, title
    FROM messages
    WHERE visible = 1
    ORDER BY created_at ASC, id ASC
  `).all();

  return json(request, env, { messages: result.results || [] });
}

async function createMessage(request, env, user, ctx) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return jsonBodyError(request, env, error);
  }

  const author = cleanString(body.author);
  const content = cleanString(body.content);
  const mood = body.mood == null ? null : cleanString(body.mood);
  const title = body.title == null ? "" : cleanString(body.title);

  if (title.length > MAX_TITLE_LENGTH) {
    return json(request, env, { error: `主题最多 ${MAX_TITLE_LENGTH} 个字符` }, 400);
  }
  if (!author || author.length > MAX_AUTHOR_LENGTH) {
    return json(request, env, { error: `author 长度必须为 1-${MAX_AUTHOR_LENGTH} 个字符` }, 400);
  }
  if (!content || content.length > MAX_CONTENT_LENGTH) {
    return json(request, env, { error: `content 长度必须为 1-${MAX_CONTENT_LENGTH} 个字符` }, 400);
  }
  if (mood !== null && mood.length > MAX_MOOD_LENGTH) {
    return json(request, env, { error: `mood 最多 ${MAX_MOOD_LENGTH} 个字符` }, 400);
  }

  const message = {
    id: crypto.randomUUID(),
    author,
    content,
    created_at: new Date().toISOString(),
    mood: mood || null,
    title: title || null
  };

  await env.DB.prepare(`
    INSERT INTO messages (id, author, content, created_at, mood, title, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
  `).bind(
    message.id,
    message.author,
    message.content,
    message.created_at,
    message.mood,
    message.title
  ).run();

  // Tell the other person by email. Runs after the response so a mail problem never blocks the message.
  const notice = notifyNewMessage(env, user, message).catch(error => console.error("notify email failed", error));
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(notice);

  return json(request, env, { ok: true, message }, 201);
}

/* ---------- new message email ---------- */

// NOTIFY_EMAIL is a send_email binding (Cloudflare Email Routing); both addresses must be verified
// destinations there. The email only says a new message arrived — the content stays on the site.
const NOTIFY_FROM = "notify@luludeng.space";
const SITE_URL = "https://luludeng.space/";

function emailOf(env, person) {
  for (const pair of String(env.WISH_OWNERS || "").split(",")) {
    const [key, address] = pair.split("=").map(part => part.trim());
    if (key && key.toLowerCase() === person && address) return address;
  }
  return null;
}

function base64Utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function shanghaiTime(iso) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(iso)).map(part => [part.type, part.value]));
  return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;
}

function buildNoticeEmail(fromName, to, toName, message) {
  const subject = `${fromName}给你写了一封新留言`;
  const text = [
    `${toName}：`,
    "",
    `${fromName}在留言板给你写了一封新留言（${shanghaiTime(message.created_at)}）。`,
    "",
    `登录网站去看看吧：${SITE_URL}`,
    "",
    "—— 噜噜 & 噔噔的小站"
  ].join("\r\n");
  const body = base64Utf8(text).replace(/.{1,76}/g, "$&\r\n");
  return [
    `From: =?UTF-8?B?${base64Utf8("噜噜 & 噔噔的小站")}?= <${NOTIFY_FROM}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${base64Utf8(subject)}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@luludeng.space>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body
  ].join("\r\n");
}

async function notifyNewMessage(env, user, message) {
  if (!env.NOTIFY_EMAIL) return;
  const writer = personOf(env, user);
  if (!writer) return;
  const reader = Object.keys(PEOPLE).find(key => key !== writer);
  const to = reader && emailOf(env, reader);
  if (!to) return;
  const raw = buildNoticeEmail(PEOPLE[writer], to, PEOPLE[reader], message);
  const { EmailMessage } = await import("cloudflare:email");
  await env.NOTIFY_EMAIL.send(new EmailMessage(NOTIFY_FROM, to, raw));
}

async function deleteMessage(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) {
    return json(request, env, { error: "缺少有效的留言 id" }, 400);
  }

  const result = await env.DB.prepare(`
    UPDATE messages
    SET visible = 0
    WHERE id = ?1 AND visible = 1
  `).bind(id).run();

  if (!result.meta?.changes) {
    return json(request, env, { error: "没有找到这条留言" }, 404);
  }

  return json(request, env, { ok: true });
}

/* ---------- photos ---------- */

function photoFileUrl(url, objectKey) {
  return `${url.origin}${PHOTO_FILE_PREFIX}${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

function publicPhoto(url, row) {
  return {
    id: row.id,
    src: photoFileUrl(url, row.object_key),
    name: row.name,
    place: row.place,
    created_at: row.created_at
  };
}

async function isKnownPlace(env, place) {
  const wanted = normalizePlace(place);
  if (STATIC_PLACE_ALIASES.some(group => group.some(item => normalizePlace(item) === wanted))) {
    return true;
  }
  const { results } = await env.DB.prepare("SELECT name FROM places").all();
  return (results || []).some(row => normalizePlace(row.name) === wanted);
}

async function listPhotos(request, env, url) {
  const [photos, hidden, names] = await Promise.all([
    env.DB.prepare(`
      SELECT id, object_key, name, place, created_at
      FROM photos
      WHERE status = 'visible'
      ORDER BY created_at ASC, id ASC
    `).all(),
    env.DB.prepare("SELECT src FROM hidden_static_photos").all(),
    env.DB.prepare("SELECT src, name FROM static_photo_names").all()
  ]);

  return json(request, env, {
    photos: (photos.results || []).map(row => publicPhoto(url, row)),
    hidden: (hidden.results || []).map(row => row.src),
    names: Object.fromEntries((names.results || []).map(row => [row.src, row.name]))
  });
}

// POST { id, name } renames an uploaded photo; POST { path, name } renames a photo committed under
// assets/ (its file stays as it is, the new name is kept in static_photo_names).
async function renamePhoto(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return jsonBodyError(request, env, error);
  }
  const id = cleanString(body.id);
  const path = cleanString(body.path);
  const name = cleanString(body.name);
  if (!name || name.length > MAX_PHOTO_NAME_LENGTH) {
    return json(request, env, { error: `照片名字需要 1-${MAX_PHOTO_NAME_LENGTH} 个字` }, 400);
  }

  if (id) {
    if (id.length > 128) return json(request, env, { error: "照片 id 无效" }, 400);
    const result = await env.DB.prepare(
      "UPDATE photos SET name = ?2 WHERE id = ?1 AND status != 'deleted'"
    ).bind(id, name).run();
    if (!result.meta?.changes) return json(request, env, { error: "没有找到这张照片" }, 404);
    return json(request, env, { ok: true, name });
  }

  if (path && path.length <= 512 && path.startsWith("assets/") && !path.includes("..")) {
    await env.DB.prepare(`
      INSERT INTO static_photo_names (src, name, updated_at) VALUES (?1, ?2, ?3)
      ON CONFLICT(src) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at
    `).bind(path, name, new Date().toISOString()).run();
    return json(request, env, { ok: true, name });
  }

  return json(request, env, { error: "缺少有效的照片 id 或路径" }, 400);
}

async function uploadPhoto(request, env, url) {
  const place = cleanString(url.searchParams.get("address"));
  const filename = cleanString(url.searchParams.get("filename"));
  const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
  const contentType = PHOTO_TYPES[extension];
  const size = Number(request.headers.get("Content-Length") || 0);

  if (!place || place.length > MAX_PLACE_LENGTH) {
    return json(request, env, { error: `地址长度必须为 1-${MAX_PLACE_LENGTH} 个字符` }, 400);
  }
  if (!contentType) {
    return json(request, env, { error: "暂不支持这种格式，请选择 JPG、PNG、WEBP、GIF 或 AVIF。" }, 415);
  }
  if (!size || !request.body) {
    return json(request, env, { error: "没有收到照片内容" }, 411);
  }
  if (size > MAX_PHOTO_BYTES) {
    return json(request, env, { error: "照片不能超过 25MB。" }, 413);
  }

  const id = crypto.randomUUID();
  const objectKey = `photos/${id}.${extension === "jpeg" ? "jpg" : extension}`;
  const name = (filename.replace(/\.[^.]+$/, "") || "photo").slice(0, MAX_PHOTO_NAME_LENGTH);
  const known = await isKnownPlace(env, place);
  const createdAt = new Date().toISOString();

  await env.PHOTOS.put(objectKey, request.body, {
    httpMetadata: { contentType, cacheControl: "private, max-age=31536000, immutable" },
    customMetadata: { name, place }
  });

  await env.DB.prepare(`
    INSERT INTO photos (id, object_key, name, place, content_type, size, status, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
  `).bind(id, objectKey, name, place, contentType, size, known ? "visible" : "pending", createdAt).run();

  const photo = publicPhoto(url, { id, object_key: objectKey, name, place, created_at: createdAt });
  return json(request, env, {
    ok: true,
    photo,
    needsLocation: !known,
    pendingId: known ? null : id,
    address: place
  }, 201);
}

async function confirmPhoto(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return jsonBodyError(request, env, error);
  }

  // Several photos uploaded together for one new address arrive as `pendingIds`; a single `pendingId` still works.
  const rawIds = Array.isArray(body.pendingIds) ? body.pendingIds : [body.pendingId];
  const pendingIds = [...new Set(rawIds.map(cleanString).filter(id => id && id.length <= 128))];
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!pendingIds.length) {
    return json(request, env, { error: "缺少待确认的照片" }, 400);
  }
  if (pendingIds.length > MAX_PHOTOS_PER_UPLOAD) {
    return json(request, env, { error: `一次最多确认 ${MAX_PHOTOS_PER_UPLOAD} 张照片` }, 400);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90) {
    return json(request, env, { error: "地图位置无效" }, 400);
  }
  // Leaflet keeps going past ±180 when the world wraps; bring it back into range.
  const wrappedLng = ((((lng + 180) % 360) + 360) % 360) - 180;

  const slots = pendingIds.map((_, index) => `?${index + 1}`).join(", ");
  const { results } = await env.DB.prepare(
    `SELECT id, place FROM photos WHERE id IN (${slots}) AND status = 'pending'`
  ).bind(...pendingIds).all();
  const found = results || [];
  if (!found.length) {
    return json(request, env, { error: "没有找到待确认的照片，可能已经确认过了" }, 404);
  }
  // One pin per confirmation: only photos waiting for the same address as the first one are shown.
  const place = (found.find(row => row.id === pendingIds[0]) || found[0]).place;
  const confirmIds = found.filter(row => row.place === place).map(row => row.id);

  const createdAt = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO places (name, lat, lng, created_at) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(name) DO NOTHING
    `).bind(place, lat, wrappedLng, createdAt),
    ...confirmIds.map(id => env.DB.prepare("UPDATE photos SET status = 'visible' WHERE id = ?1 AND status = 'pending'").bind(id))
  ]);

  return json(request, env, { ok: true, confirmed: confirmIds.length, place: { name: place, lat, lng: wrappedLng } });
}

async function deletePhoto(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  const path = cleanString(url.searchParams.get("path"));

  if (id) {
    if (id.length > 128) return json(request, env, { error: "照片 id 无效" }, 400);
    const result = await env.DB.prepare(
      "UPDATE photos SET status = 'deleted' WHERE id = ?1 AND status != 'deleted'"
    ).bind(id).run();
    if (!result.meta?.changes) return json(request, env, { error: "没有找到这张照片" }, 404);
    return json(request, env, { ok: true });
  }

  // Photos committed to the repository can't be removed from GitHub Pages by the Worker,
  // so they are hidden from the wall instead.
  if (path && path.length <= 512 && path.startsWith("assets/") && !path.includes("..")) {
    await env.DB.prepare(`
      INSERT INTO hidden_static_photos (src, created_at) VALUES (?1, ?2)
      ON CONFLICT(src) DO NOTHING
    `).bind(path, new Date().toISOString()).run();
    return json(request, env, { ok: true });
  }

  return json(request, env, { error: "缺少有效的照片 id 或路径" }, 400);
}

async function servePhotoFile(request, env, url) {
  let objectKey;
  try {
    objectKey = decodeURIComponent(url.pathname.slice(PHOTO_FILE_PREFIX.length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!objectKey.startsWith("photos/") || objectKey.includes("..")) {
    return new Response("Not found", { status: 404 });
  }

  const row = await env.DB.prepare(
    "SELECT status FROM photos WHERE object_key = ?1"
  ).bind(objectKey).first();
  if (!row || row.status === "deleted") {
    return new Response("Not found", { status: 404 });
  }

  const object = await env.PHOTOS.get(objectKey, {
    onlyIf: request.headers,
    range: request.headers
  });
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  // 换装 (home-theme.js) reads a wall photo with fetch to shrink it into a home background.
  Object.entries(corsHeaders(request, env)).forEach(([name, value]) => headers.set(name, value));

  if (!("body" in object) || !object.body) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(object.body, { headers });
}

/* ---------- places ---------- */

async function listPlaces(request, env) {
  const { results } = await env.DB.prepare(
    "SELECT name, lat, lng, created_at FROM places ORDER BY created_at ASC"
  ).all();
  return json(request, env, { places: results || [] });
}

/* ---------- wishes ---------- */

// Each person has their own wish list. Making a wish uses one slot of their allowance; the allowance is
// a ledger (wish_allowance) that the owner can raise (with a reason) or lower. Remaining =
// sum(allowance deltas) - wishes made (deleted pending wishes give their slot back).
const PEOPLE = { lulu: "噜噜", dengdeng: "噔噔" };
const MAX_WISH_LENGTH = 200;
const MAX_REASON_LENGTH = 100;
const MAX_ALLOWANCE_STEP = 20;

// WISH_OWNERS secret: "lulu=email1,dengdeng=email2". Unknown emails can read but not change anything.
function personOf(env, user) {
  if (env.ACCESS_DISABLED === "true" && env.DEV_PERSON) return env.DEV_PERSON;
  const email = String(user.email || "").toLowerCase();
  for (const pair of String(env.WISH_OWNERS || "").split(",")) {
    const [person, address] = pair.split("=").map(part => part.trim().toLowerCase());
    if (PEOPLE[person] && address && address === email) return person;
  }
  return null;
}

async function wishSummary(env, owner) {
  const [wishes, allowance] = await Promise.all([
    env.DB.prepare(`
      SELECT id, text, created_at, done, done_at, done_by
      FROM wishes WHERE owner = ?1 AND visible = 1
      ORDER BY created_at ASC, id ASC
    `).bind(owner).all(),
    env.DB.prepare(`
      SELECT delta, reason, created_by, created_at
      FROM wish_allowance WHERE owner = ?1
      ORDER BY created_at DESC, id DESC
    `).bind(owner).all()
  ]);
  const list = (wishes.results || []).map(row => ({ ...row, done: row.done === 1 }));
  const changes = allowance.results || [];
  const granted = changes.reduce((sum, row) => sum + Number(row.delta || 0), 0);
  const done = list.filter(wish => wish.done).length;
  return {
    key: owner,
    name: PEOPLE[owner],
    done,
    pending: list.length - done,
    granted,
    remaining: Math.max(0, granted - list.length),
    wishes: list,
    allowance: changes.slice(0, 50)
  };
}

async function listWishes(request, env, user) {
  const me = personOf(env, user);
  const people = await Promise.all(Object.keys(PEOPLE).map(owner => wishSummary(env, owner)));
  return json(request, env, { me, people });
}

async function requirePerson(request, env, user) {
  const me = personOf(env, user);
  if (!me) return { error: json(request, env, { error: "没有认出你是噜噜还是噔噔，请检查 WISH_OWNERS 设置" }, 403) };
  return { me };
}

async function createWish(request, env, user) {
  const { me, error } = await requirePerson(request, env, user);
  if (error) return error;
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const text = cleanString(body.text);
  if (!text || text.length > MAX_WISH_LENGTH) {
    return json(request, env, { error: `愿望需要 1-${MAX_WISH_LENGTH} 个字` }, 400);
  }
  const summary = await wishSummary(env, me);
  if (summary.remaining < 1) {
    return json(request, env, { error: "许愿名额用完了，先增加名额吧" }, 409);
  }
  const wish = { id: crypto.randomUUID(), text, created_at: new Date().toISOString() };
  await env.DB.prepare(`
    INSERT INTO wishes (id, owner, text, created_at, done, visible) VALUES (?1, ?2, ?3, ?4, 0, 1)
  `).bind(wish.id, me, wish.text, wish.created_at).run();
  return json(request, env, { ok: true, wish }, 201);
}

async function checkWish(request, env, user) {
  const { me, error } = await requirePerson(request, env, user);
  if (error) return error;
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const id = cleanString(body.id);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的愿望 id" }, 400);
  const done = body.done === true;
  const result = await env.DB.prepare(`
    UPDATE wishes
    SET done = ?2, done_at = ?3, done_by = ?4
    WHERE id = ?1 AND visible = 1
  `).bind(id, done ? 1 : 0, done ? new Date().toISOString() : null, done ? me : null).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这个愿望" }, 404);
  return json(request, env, { ok: true });
}

async function deleteWish(request, env, user, url) {
  const { me, error } = await requirePerson(request, env, user);
  if (error) return error;
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的愿望 id" }, 400);
  const result = await env.DB.prepare(`
    UPDATE wishes SET visible = 0
    WHERE id = ?1 AND owner = ?2 AND done = 0 AND visible = 1
  `).bind(id, me).run();
  if (!result.meta?.changes) {
    return json(request, env, { error: "只能删除自己还没实现的愿望" }, 404);
  }
  return json(request, env, { ok: true });
}

async function changeAllowance(request, env, user) {
  const { me, error } = await requirePerson(request, env, user);
  if (error) return error;
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const delta = Number(body.delta);
  const reason = cleanString(body.reason);
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_ALLOWANCE_STEP) {
    return json(request, env, { error: `每次可以增减 1-${MAX_ALLOWANCE_STEP} 个名额` }, 400);
  }
  if (delta > 0 && !reason) {
    return json(request, env, { error: "增加名额需要写一个理由" }, 400);
  }
  if (reason.length > MAX_REASON_LENGTH) {
    return json(request, env, { error: `理由最多 ${MAX_REASON_LENGTH} 个字` }, 400);
  }
  if (delta < 0) {
    const summary = await wishSummary(env, me);
    if (summary.remaining + delta < 0) {
      return json(request, env, { error: `最多只能减少 ${summary.remaining} 个` }, 409);
    }
  }
  await env.DB.prepare(`
    INSERT INTO wish_allowance (id, owner, delta, reason, created_by, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  `).bind(crypto.randomUUID(), me, delta, reason || null, me, new Date().toISOString()).run();
  return json(request, env, { ok: true });
}

/* ---------- map pins ---------- */

// Footprints and wishes added on the map, plus places hidden from it (right-click delete),
// shared by every device. Deletes are soft so 撤销 can bring them back.
const MAX_PIN_NAME_LENGTH = 50;
const MAX_HIDDEN_KEY_LENGTH = 200;

function wrapLongitude(lng) {
  const wrapped = lng >= -180 && lng <= 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180;
  return Math.round(wrapped * 1e6) / 1e6;
}

async function listPins(request, env) {
  const [pins, hidden] = await Promise.all([
    env.DB.prepare(`
      SELECT id, name, type, lat, lng, created_by, created_at
      FROM map_pins WHERE visible = 1
      ORDER BY created_at ASC, id ASC
    `).all(),
    env.DB.prepare("SELECT key FROM map_hidden").all()
  ]);
  return json(request, env, {
    pins: pins.results || [],
    hidden: (hidden.results || []).map(row => row.key)
  });
}

async function createPin(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const name = cleanString(body.name);
  const type = body.type === "wish" ? "wish" : body.type === "footprint" ? "footprint" : "";
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!name || name.length > MAX_PIN_NAME_LENGTH) {
    return json(request, env, { error: `地点名称需要 1-${MAX_PIN_NAME_LENGTH} 个字` }, 400);
  }
  if (!type) return json(request, env, { error: "图钉类型无效" }, 400);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90) {
    return json(request, env, { error: "地图位置无效" }, 400);
  }
  const pin = {
    id: crypto.randomUUID(),
    name,
    type,
    lat: Math.round(lat * 1e6) / 1e6,
    lng: wrapLongitude(lng),
    created_by: personOf(env, user) || null,
    created_at: new Date().toISOString()
  };
  await env.DB.prepare(`
    INSERT INTO map_pins (id, name, type, lat, lng, created_by, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1)
  `).bind(pin.id, pin.name, pin.type, pin.lat, pin.lng, pin.created_by, pin.created_at).run();
  return json(request, env, { ok: true, pin }, 201);
}

async function deletePins(request, env, url) {
  if (url.searchParams.get("all") === "1") {
    await env.DB.prepare("UPDATE map_pins SET visible = 0 WHERE visible = 1").run();
    return json(request, env, { ok: true });
  }
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的图钉 id" }, 400);
  const result = await env.DB.prepare("UPDATE map_pins SET visible = 0 WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这个图钉" }, 404);
  return json(request, env, { ok: true });
}

async function restorePin(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const id = cleanString(body.id);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的图钉 id" }, 400);
  const result = await env.DB.prepare("UPDATE map_pins SET visible = 1 WHERE id = ?1 AND visible = 0").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到可以恢复的图钉" }, 404);
  return json(request, env, { ok: true });
}

async function hidePlace(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const key = cleanString(body.key);
  if (!key || key.length > MAX_HIDDEN_KEY_LENGTH) return json(request, env, { error: "地点标识无效" }, 400);
  await env.DB.prepare(`
    INSERT INTO map_hidden (key, created_at) VALUES (?1, ?2) ON CONFLICT(key) DO NOTHING
  `).bind(key, new Date().toISOString()).run();
  return json(request, env, { ok: true });
}

async function unhidePlace(request, env, url) {
  const key = cleanString(url.searchParams.get("key"));
  if (!key || key.length > MAX_HIDDEN_KEY_LENGTH) return json(request, env, { error: "地点标识无效" }, 400);
  await env.DB.prepare("DELETE FROM map_hidden WHERE key = ?1").bind(key).run();
  return json(request, env, { ok: true });
}

/* ---------- food map ---------- */

// A food spot is a place we ate (name, city + optional street address, note, rating, date) with up
// to MAX_FOOD_PHOTOS photos. Each of us gives our own score, 0.1-5.0 in steps of 0.1 (score_lulu /
// score_dengdeng, migration 0019); a request only ever sets the sender's own score (my_score). The older
// shared `score` / `stars` / `rating` columns are no longer written; they are only shown for spots that
// nobody has scored since (as `rating`, which is otherwise the average of our two scores).
// Photos are stored in R2 under food/. The map pins spots at their city's position.
const MAX_FOOD_NAME_LENGTH = 40;
const MAX_FOOD_CITY_LENGTH = 50;
const MAX_FOOD_ADDRESS_LENGTH = 100;
const MAX_FOOD_NOTE_LENGTH = 500;
const MAX_FOOD_PHOTOS = 9;
const MAX_FOOD_PHOTO_BYTES = 15 * 1024 * 1024;

function foodFileUrl(url, objectKey) {
  return `${url.origin}${FOOD_FILE_PREFIX}${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

// Validates the editable fields of a spot. Returns { spot } or { error }.
function readFoodFields(body) {
  const name = cleanString(body.name);
  const city = cleanString(body.city);
  const address = cleanString(body.address);
  const note = cleanString(body.note);
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  // my_score: the sender's own score; absent = leave it as it is, null = clear it. Pages from before the
  // per-person scores send `rating` instead, which is taken as the sender's score.
  const scoreKey = Object.hasOwn(body, "my_score") ? "my_score" : Object.hasOwn(body, "rating") ? "rating" : null;
  const rating = !scoreKey || body[scoreKey] == null || body[scoreKey] === "" ? null : Number(body[scoreKey]);
  const visitedOn = cleanString(body.visited_on);
  if (!name || name.length > MAX_FOOD_NAME_LENGTH) return { error: `店名需要 1-${MAX_FOOD_NAME_LENGTH} 个字` };
  if (!city || city.length > MAX_FOOD_CITY_LENGTH) return { error: "请选择城市" };
  if (address.length > MAX_FOOD_ADDRESS_LENGTH) return { error: `详细地址最多 ${MAX_FOOD_ADDRESS_LENGTH} 个字` };
  if (note.length > MAX_FOOD_NOTE_LENGTH) return { error: `评价最多 ${MAX_FOOD_NOTE_LENGTH} 个字` };
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90) return { error: "地图位置无效" };
  if (rating !== null && !(Number.isFinite(rating) && Math.abs(rating * 10 - Math.round(rating * 10)) < 1e-6 && rating >= 0.1 && rating <= 5)) return { error: "评分需要 0.1-5.0 分，最多一位小数" };
  if (visitedOn && !/^\d{4}-\d{2}-\d{2}$/.test(visitedOn)) return { error: "日期格式无效" };
  return {
    score: scoreKey ? { value: rating === null ? null : Math.round(rating * 10) / 10 } : null,
    spot: {
      name, city, address, note,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: wrapLongitude(lng),
      visited_on: visitedOn || null
    }
  };
}

const FOOD_SCORE_COLUMNS = { lulu: "score_lulu", dengdeng: "score_dengdeng" };

async function listFood(request, env, url, user) {
  const [spots, photos] = await Promise.all([
    env.DB.prepare(`
      SELECT id, name, city, address, lat, lng, note, score_lulu, score_dengdeng,
        CASE
          WHEN score_lulu IS NOT NULL AND score_dengdeng IS NOT NULL THEN round((score_lulu + score_dengdeng) / 2, 2)
          ELSE COALESCE(score_lulu, score_dengdeng, score, stars, rating)
        END AS rating,
        visited_on, created_by, created_at
      FROM food_spots WHERE visible = 1
      ORDER BY COALESCE(visited_on, substr(created_at, 1, 10)) DESC, created_at DESC
    `).all(),
    env.DB.prepare(`
      SELECT p.id, p.spot_id, p.object_key FROM food_photos p
      JOIN food_spots s ON s.id = p.spot_id AND s.visible = 1
      WHERE p.visible = 1 ORDER BY p.created_at ASC, p.id ASC
    `).all()
  ]);
  const bySpot = new Map();
  for (const photo of photos.results || []) {
    if (!bySpot.has(photo.spot_id)) bySpot.set(photo.spot_id, []);
    bySpot.get(photo.spot_id).push({ id: photo.id, src: foodFileUrl(url, photo.object_key) });
  }
  return json(request, env, {
    me: personOf(env, user),
    spots: (spots.results || []).map(spot => ({ ...spot, photos: bySpot.get(spot.id) || [] }))
  });
}

async function createFood(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const { spot, score, error } = readFoodFields(body);
  if (error) return json(request, env, { error }, 400);
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const createdBy = personOf(env, user) || null;
  const scores = { score_lulu: null, score_dengdeng: null };
  if (score && createdBy) scores[FOOD_SCORE_COLUMNS[createdBy]] = score.value;
  await env.DB.prepare(`
    INSERT INTO food_spots (id, name, city, address, lat, lng, note, score_lulu, score_dengdeng, visited_on, created_by, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1)
  `).bind(id, spot.name, spot.city, spot.address, spot.lat, spot.lng, spot.note, scores.score_lulu, scores.score_dengdeng, spot.visited_on, createdBy, createdAt).run();
  return json(request, env, { ok: true, spot: { id, ...spot, ...scores, created_by: createdBy, created_at: createdAt, photos: [] } }, 201);
}

async function updateFood(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const id = cleanString(body.id);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的美食 id" }, 400);
  const { spot, score, error } = readFoodFields(body);
  if (error) return json(request, env, { error }, 400);
  const me = personOf(env, user);
  if (score && !me) return json(request, env, { error: "没有认出你是噜噜还是噔噔，不能打分" }, 403);
  const result = await env.DB.prepare(`
    UPDATE food_spots SET name = ?2, city = ?3, address = ?4, lat = ?5, lng = ?6, note = ?7, visited_on = ?8
    WHERE id = ?1 AND visible = 1
  `).bind(id, spot.name, spot.city, spot.address, spot.lat, spot.lng, spot.note, spot.visited_on).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这家店" }, 404);
  // Only the sender's own score column, chosen from a fixed list.
  if (score) await env.DB.prepare(`UPDATE food_spots SET ${FOOD_SCORE_COLUMNS[me]} = ?2 WHERE id = ?1 AND visible = 1`).bind(id, score.value).run();
  return json(request, env, { ok: true });
}

async function deleteFood(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的美食 id" }, 400);
  const result = await env.DB.prepare("UPDATE food_spots SET visible = 0 WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这家店" }, 404);
  return json(request, env, { ok: true });
}

async function uploadFoodPhoto(request, env, url) {
  const spotId = cleanString(url.searchParams.get("spot"));
  const filename = cleanString(url.searchParams.get("filename"));
  const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
  const contentType = PHOTO_TYPES[extension];
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!spotId || spotId.length > 128) return json(request, env, { error: "缺少有效的美食 id" }, 400);
  if (!contentType) return json(request, env, { error: "暂不支持这种格式，请选择 JPG、PNG、WEBP、GIF 或 AVIF。" }, 415);
  if (!size || !request.body) return json(request, env, { error: "没有收到照片内容" }, 411);
  if (size > MAX_FOOD_PHOTO_BYTES) return json(request, env, { error: "照片不能超过 15MB。" }, 413);

  const spot = await env.DB.prepare(`
    SELECT (SELECT COUNT(*) FROM food_photos WHERE spot_id = ?1 AND visible = 1) AS photo_count
    FROM food_spots WHERE id = ?1 AND visible = 1
  `).bind(spotId).first();
  if (!spot) return json(request, env, { error: "没有找到这家店" }, 404);
  if (spot.photo_count >= MAX_FOOD_PHOTOS) return json(request, env, { error: `每家店最多 ${MAX_FOOD_PHOTOS} 张照片` }, 409);

  const id = crypto.randomUUID();
  const objectKey = `food/${id}.${extension === "jpeg" ? "jpg" : extension}`;
  await env.PHOTOS.put(objectKey, request.body, {
    httpMetadata: { contentType, cacheControl: "private, max-age=31536000, immutable" },
    customMetadata: { spot: spotId }
  });
  await env.DB.prepare(`
    INSERT INTO food_photos (id, spot_id, object_key, content_type, size, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
  `).bind(id, spotId, objectKey, contentType, size, new Date().toISOString()).run();
  return json(request, env, { ok: true, photo: { id, src: foodFileUrl(url, objectKey) } }, 201);
}

async function deleteFoodPhoto(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的照片 id" }, 400);
  const result = await env.DB.prepare("UPDATE food_photos SET visible = 0 WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这张照片" }, 404);
  return json(request, env, { ok: true });
}

async function serveFoodFile(request, env, url) {
  let objectKey;
  try {
    objectKey = decodeURIComponent(url.pathname.slice(FOOD_FILE_PREFIX.length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!objectKey.startsWith("food/") || objectKey.includes("..")) return new Response("Not found", { status: 404 });
  const row = await env.DB.prepare("SELECT visible FROM food_photos WHERE object_key = ?1").bind(objectKey).first();
  if (!row || !row.visible) return new Response("Not found", { status: 404 });

  const object = await env.PHOTOS.get(objectKey, { onlyIf: request.headers, range: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

/* ---------- feedback board ---------- */

// 需求反馈: either person can file a bug report or feature request, either person can mark it
// done (with a short summary of what was done, done_note — migration 0010) or delete it. Deletes are soft and require a reason, kept in the same row so both people
// can see who removed what and why (there's no separate "undo" for this, unlike map pins).
async function listFeedback(request, env, user) {
  const [items, deletedLog] = await Promise.all([
    env.DB.prepare(`
      SELECT id, type, content, created_by, created_at, done, done_at, done_by, done_note
      FROM feedback_items
      WHERE visible = 1
      ORDER BY created_at ASC, id ASC
    `).all(),
    env.DB.prepare(`
      SELECT id, type, content, created_by, created_at, deleted_by, deleted_at, deleted_reason
      FROM feedback_items
      WHERE visible = 0
      ORDER BY deleted_at DESC, id DESC
    `).all()
  ]);
  return json(request, env, {
    me: personOf(env, user),
    items: (items.results || []).map(row => ({ ...row, done: row.done === 1 })),
    deletedLog: deletedLog.results || []
  });
}

async function createFeedback(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return jsonBodyError(request, env, error);
  }

  const type = FEEDBACK_TYPES.includes(body.type) ? body.type : "";
  const content = cleanString(body.content);
  if (!type) {
    return json(request, env, { error: "反馈类型无效" }, 400);
  }
  if (!content || content.length > MAX_FEEDBACK_LENGTH) {
    return json(request, env, { error: `反馈内容需要 1-${MAX_FEEDBACK_LENGTH} 个字` }, 400);
  }

  const item = {
    id: crypto.randomUUID(),
    type,
    content,
    created_by: personOf(env, user) || null,
    created_at: new Date().toISOString(),
    done: false,
    done_at: null,
    done_by: null
  };

  await env.DB.prepare(`
    INSERT INTO feedback_items (id, type, content, created_by, created_at, done, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, 0, 1)
  `).bind(item.id, item.type, item.content, item.created_by, item.created_at).run();

  return json(request, env, { ok: true, item }, 201);
}

async function checkFeedback(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return jsonBodyError(request, env, error);
  }

  const id = cleanString(body.id);
  if (!id || id.length > 128) {
    return json(request, env, { error: "缺少有效的反馈 id" }, 400);
  }
  const done = body.done === true;
  // Marking done needs a short summary of what was actually done; un-marking clears it.
  const note = done ? cleanString(body.note) : "";
  if (done && (!note || note.length > MAX_FEEDBACK_DONE_NOTE_LENGTH)) {
    return json(request, env, { error: `标记完成需要写一句做了什么，最多 ${MAX_FEEDBACK_DONE_NOTE_LENGTH} 个字` }, 400);
  }
  // Who finished it: 噜噜 or 噔噔 as chosen in the form, otherwise whoever is marking it.
  const doneBy = Object.hasOwn(PEOPLE, body.done_by) ? body.done_by : personOf(env, user) || null;
  const result = await env.DB.prepare(`
    UPDATE feedback_items
    SET done = ?2, done_at = ?3, done_by = ?4, done_note = ?5
    WHERE id = ?1 AND visible = 1
  `).bind(id, done ? 1 : 0, done ? new Date().toISOString() : null, done ? doneBy : null, done ? note : null).run();

  if (!result.meta?.changes) {
    return json(request, env, { error: "没有找到这条反馈" }, 404);
  }
  return json(request, env, { ok: true });
}

async function deleteFeedback(request, env, url, user) {
  const id = cleanString(url.searchParams.get("id"));
  const reason = cleanString(url.searchParams.get("reason"));
  if (!id || id.length > 128) {
    return json(request, env, { error: "缺少有效的反馈 id" }, 400);
  }
  if (!reason || reason.length > MAX_FEEDBACK_REASON_LENGTH) {
    return json(request, env, { error: `删除需要填写理由，最多 ${MAX_FEEDBACK_REASON_LENGTH} 个字` }, 400);
  }

  const result = await env.DB.prepare(`
    UPDATE feedback_items
    SET visible = 0, deleted_by = ?2, deleted_at = ?3, deleted_reason = ?4
    WHERE id = ?1 AND visible = 1
  `).bind(id, personOf(env, user) || null, new Date().toISOString(), reason).run();

  if (!result.meta?.changes) {
    return json(request, env, { error: "没有找到这条反馈" }, 404);
  }
  return json(request, env, { ok: true });
}

/* ---------- trip packing lists ---------- */

// A packing list per trip (trip key, e.g. "georgia"). Each item has a category and who brings it
// (噜噜 / 噔噔 / both). Each person has their own packed tick (packed_lulu / packed_dengdeng):
// an item for one person is packed when that person's tick is set (either of us may set it);
// an item for both is packed only when both have ticked, and each person ticks only their own.
// `packed` stores the resulting overall state. Deleting hides the item.
const PACKED_STATE_SQL = `packed = CASE owner
  WHEN 'lulu' THEN packed_lulu WHEN 'dengdeng' THEN packed_dengdeng
  ELSE (packed_lulu AND packed_dengdeng) END`;
const PACKING_TRIPS = new Set(["georgia"]);
const PACKING_CATEGORIES = new Set(["docs", "clothes", "electronics", "toiletries", "health", "other"]);
const PACKING_OWNERS = new Set(["lulu", "dengdeng", "both"]);
const MAX_PACKING_TEXT_LENGTH = 60;
const MAX_PACKING_ITEMS = 300;
const MAX_PACKING_BATCH = 60;

function packingTrip(value) {
  const trip = cleanString(value);
  return PACKING_TRIPS.has(trip) ? trip : "";
}

async function listPacking(request, env, url, user) {
  const trip = packingTrip(url.searchParams.get("trip"));
  if (!trip) return json(request, env, { error: "没有这个旅行" }, 404);
  const { results } = await env.DB.prepare(`
    SELECT id, text, category, owner, packed, packed_lulu, packed_dengdeng, packed_by, packed_at, created_by, created_at
    FROM packing_items WHERE trip = ?1 AND visible = 1
    ORDER BY created_at ASC, id ASC
  `).bind(trip).all();
  return json(request, env, {
    me: personOf(env, user),
    items: (results || []).map(item => ({
      ...item,
      packed: Boolean(item.packed),
      packed_lulu: Boolean(item.packed_lulu),
      packed_dengdeng: Boolean(item.packed_dengdeng)
    }))
  });
}

// POST { trip, items: [{ text, category, owner }] } adds one or more items (the suggested list
// is added in one go). Items whose text is already on the list are skipped.
async function createPacking(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const trip = packingTrip(body.trip);
  if (!trip) return json(request, env, { error: "没有这个旅行" }, 404);
  const incoming = Array.isArray(body.items) ? body.items : [];
  if (!incoming.length || incoming.length > MAX_PACKING_BATCH) {
    return json(request, env, { error: `一次可以添加 1-${MAX_PACKING_BATCH} 件物品` }, 400);
  }
  const items = [];
  for (const raw of incoming) {
    const text = cleanString(raw && raw.text);
    const category = cleanString(raw && raw.category);
    const owner = cleanString(raw && raw.owner) || "both";
    if (!text || text.length > MAX_PACKING_TEXT_LENGTH) {
      return json(request, env, { error: `物品名称需要 1-${MAX_PACKING_TEXT_LENGTH} 个字` }, 400);
    }
    if (!PACKING_CATEGORIES.has(category)) return json(request, env, { error: "物品分类无效" }, 400);
    if (!PACKING_OWNERS.has(owner)) return json(request, env, { error: "请选择谁来带" }, 400);
    items.push({ text, category, owner });
  }

  const { results } = await env.DB.prepare(
    "SELECT text FROM packing_items WHERE trip = ?1 AND visible = 1"
  ).bind(trip).all();
  const existing = new Set((results || []).map(row => row.text));
  const fresh = items.filter(item => !existing.has(item.text) && existing.add(item.text));
  if ((results || []).length + fresh.length > MAX_PACKING_ITEMS) {
    return json(request, env, { error: `清单最多 ${MAX_PACKING_ITEMS} 件物品` }, 409);
  }
  const createdBy = personOf(env, user) || null;
  const base = Date.now();
  const created = fresh.map((item, index) => ({
    id: crypto.randomUUID(),
    ...item,
    packed: false,
    packed_lulu: false,
    packed_dengdeng: false,
    packed_by: null,
    packed_at: null,
    created_by: createdBy,
    // Keep the given order when several items are added at once.
    created_at: new Date(base + index).toISOString()
  }));
  if (created.length) {
    await env.DB.batch(created.map(item => env.DB.prepare(`
      INSERT INTO packing_items (id, trip, text, category, owner, packed, created_by, created_at, visible)
      VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, 1)
    `).bind(item.id, trip, item.text, item.category, item.owner, item.created_by, item.created_at)));
  }
  return json(request, env, { ok: true, items: created, skipped: items.length - created.length }, 201);
}

// POST { id, packed } ticks or unticks (see the rules above); POST { id, owner } / { id, category }
// changes those.
async function updatePacking(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const id = cleanString(body.id);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的物品 id" }, 400);
  let statement;
  if (typeof body.packed === "boolean") {
    const item = await env.DB.prepare("SELECT owner FROM packing_items WHERE id = ?1 AND visible = 1").bind(id).first();
    if (!item) return json(request, env, { error: "没有找到这件物品" }, 404);
    const me = personOf(env, user);
    // Whose tick changes: the owner's for a one-person item, your own for a shared one.
    const person = item.owner === "both" ? me : item.owner;
    if (!person) return json(request, env, { error: "没有认出你是噜噜还是噔噔，不能替两个人一起打勾" }, 403);
    const column = person === "lulu" ? "packed_lulu" : "packed_dengdeng";
    statement = env.DB.prepare(`
      UPDATE packing_items SET ${column} = ?2, packed_by = ?3, packed_at = ?4 WHERE id = ?1 AND visible = 1
    `).bind(id, body.packed ? 1 : 0, body.packed ? me || null : null, body.packed ? new Date().toISOString() : null);
  } else if (body.owner !== undefined) {
    if (!PACKING_OWNERS.has(body.owner)) return json(request, env, { error: "请选择谁来带" }, 400);
    statement = env.DB.prepare("UPDATE packing_items SET owner = ?2 WHERE id = ?1 AND visible = 1").bind(id, body.owner);
  } else if (body.category !== undefined) {
    if (!PACKING_CATEGORIES.has(body.category)) return json(request, env, { error: "物品分类无效" }, 400);
    statement = env.DB.prepare("UPDATE packing_items SET category = ?2 WHERE id = ?1 AND visible = 1").bind(id, body.category);
  } else {
    return json(request, env, { error: "没有要修改的内容" }, 400);
  }
  const result = await statement.run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这件物品" }, 404);
  // Ticks or owner changed: work out the overall packed state again.
  await env.DB.prepare(`UPDATE packing_items SET ${PACKED_STATE_SQL} WHERE id = ?1`).bind(id).run();
  return json(request, env, { ok: true });
}

async function deletePacking(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的物品 id" }, 400);
  const result = await env.DB.prepare("UPDATE packing_items SET visible = 0 WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这件物品" }, 404);
  return json(request, env, { ok: true });
}

/* ---------- trip day notes ---------- */

// Notes for each day of a trip (行程备忘). Either person can add notes to any day in the trip's
// date range; a note can be removed by the person who wrote it.
const TRIP_DAYS = { georgia: ["2026-12-08", "2026-12-21"] };
const MAX_TRIP_NOTE_LENGTH = 200;
const MAX_TRIP_NOTES_PER_DAY = 30;
const MAX_TRIP_NOTE_PHOTOS = 9;
const MAX_TRIP_NOTE_PHOTO_BYTES = 15 * 1024 * 1024;

function tripNoteFileUrl(url, objectKey) {
  return `${url.origin}${TRIP_NOTE_FILE_PREFIX}${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

async function listTripNotes(request, env, url, user) {
  const trip = cleanString(url.searchParams.get("trip"));
  const range = TRIP_DAYS[trip];
  if (!range) return json(request, env, { error: "没有这个旅行" }, 404);
  const [notes, photos] = await Promise.all([
    env.DB.prepare(`
      SELECT id, day, text, created_by, created_at
      FROM trip_notes WHERE trip = ?1 AND visible = 1
      ORDER BY day ASC, created_at ASC, id ASC
    `).bind(trip).all(),
    env.DB.prepare(`
      SELECT p.id, p.note_id, p.object_key FROM trip_note_photos p
      JOIN trip_notes n ON n.id = p.note_id AND n.trip = ?1 AND n.visible = 1
      WHERE p.visible = 1 ORDER BY p.created_at ASC, p.id ASC
    `).bind(trip).all()
  ]);
  const byNote = new Map();
  for (const photo of photos.results || []) {
    if (!byNote.has(photo.note_id)) byNote.set(photo.note_id, []);
    byNote.get(photo.note_id).push({ id: photo.id, src: tripNoteFileUrl(url, photo.object_key) });
  }
  return json(request, env, {
    me: personOf(env, user),
    from: range[0],
    to: range[1],
    notes: (notes.results || []).map(note => ({ ...note, photos: byNote.get(note.id) || [] }))
  });
}

async function createTripNote(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const trip = cleanString(body.trip);
  const range = TRIP_DAYS[trip];
  if (!range) return json(request, env, { error: "没有这个旅行" }, 404);
  const day = cleanString(body.day);
  const text = cleanString(body.text);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < range[0] || day > range[1]) {
    return json(request, env, { error: "这一天不在旅行日期里" }, 400);
  }
  if (!text || text.length > MAX_TRIP_NOTE_LENGTH) {
    return json(request, env, { error: `备忘需要 1-${MAX_TRIP_NOTE_LENGTH} 个字` }, 400);
  }
  const me = personOf(env, user);
  if (!me) return json(request, env, { error: "没有认出你是噜噜还是噔噔，请检查 WISH_OWNERS 设置" }, 403);
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM trip_notes WHERE trip = ?1 AND day = ?2 AND visible = 1"
  ).bind(trip, day).first();
  if (count && count.n >= MAX_TRIP_NOTES_PER_DAY) {
    return json(request, env, { error: `每天最多 ${MAX_TRIP_NOTES_PER_DAY} 条备忘` }, 409);
  }
  const note = { id: crypto.randomUUID(), day, text, created_by: me, created_at: new Date().toISOString() };
  await env.DB.prepare(`
    INSERT INTO trip_notes (id, trip, day, text, created_by, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
  `).bind(note.id, trip, note.day, note.text, note.created_by, note.created_at).run();
  return json(request, env, { ok: true, note }, 201);
}

async function deleteTripNote(request, env, url, user) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的备忘 id" }, 400);
  const me = personOf(env, user);
  const note = await env.DB.prepare("SELECT created_by FROM trip_notes WHERE id = ?1 AND visible = 1").bind(id).first();
  if (!note) return json(request, env, { error: "没有找到这条备忘" }, 404);
  if (!me || note.created_by !== me) return json(request, env, { error: "只能删除自己写的备忘" }, 403);
  await env.DB.prepare("UPDATE trip_notes SET visible = 0 WHERE id = ?1").bind(id).run();
  return json(request, env, { ok: true });
}

// POST ?note=ID&filename=... with the image as the body. Only the note's author can add or remove photos.
async function uploadTripNotePhoto(request, env, url, user) {
  const noteId = cleanString(url.searchParams.get("note"));
  const filename = cleanString(url.searchParams.get("filename"));
  const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
  const contentType = Object.hasOwn(PHOTO_TYPES, extension) ? PHOTO_TYPES[extension] : "";
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!noteId || noteId.length > 128) return json(request, env, { error: "缺少有效的备忘 id" }, 400);
  if (!contentType) return json(request, env, { error: "暂不支持这种格式，请选择 JPG、PNG、WEBP、GIF 或 AVIF。" }, 415);
  if (!size || !request.body) return json(request, env, { error: "没有收到图片内容" }, 411);
  if (size > MAX_TRIP_NOTE_PHOTO_BYTES) return json(request, env, { error: "图片不能超过 15MB。" }, 413);

  const me = personOf(env, user);
  const note = await env.DB.prepare(`
    SELECT created_by, (SELECT COUNT(*) FROM trip_note_photos WHERE note_id = ?1 AND visible = 1) AS photo_count
    FROM trip_notes WHERE id = ?1 AND visible = 1
  `).bind(noteId).first();
  if (!note) return json(request, env, { error: "没有找到这条备忘" }, 404);
  if (!me || note.created_by !== me) return json(request, env, { error: "只能给自己写的备忘加图片" }, 403);
  if (note.photo_count >= MAX_TRIP_NOTE_PHOTOS) {
    return json(request, env, { error: `每条备忘最多 ${MAX_TRIP_NOTE_PHOTOS} 张图片` }, 409);
  }

  const id = crypto.randomUUID();
  const objectKey = `trip-notes/${id}.${extension === "jpeg" ? "jpg" : extension}`;
  await env.PHOTOS.put(objectKey, request.body, {
    httpMetadata: { contentType, cacheControl: "private, max-age=31536000, immutable" },
    customMetadata: { note: noteId }
  });
  await env.DB.prepare(`
    INSERT INTO trip_note_photos (id, note_id, object_key, content_type, size, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
  `).bind(id, noteId, objectKey, contentType, size, new Date().toISOString()).run();
  return json(request, env, { ok: true, photo: { id, src: tripNoteFileUrl(url, objectKey) } }, 201);
}

async function deleteTripNotePhoto(request, env, url, user) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的图片 id" }, 400);
  const me = personOf(env, user);
  const photo = await env.DB.prepare(`
    SELECT n.created_by FROM trip_note_photos p
    JOIN trip_notes n ON n.id = p.note_id AND n.visible = 1
    WHERE p.id = ?1 AND p.visible = 1
  `).bind(id).first();
  if (!photo) return json(request, env, { error: "没有找到这张图片" }, 404);
  if (!me || photo.created_by !== me) return json(request, env, { error: "只能删除自己备忘里的图片" }, 403);
  await env.DB.prepare("UPDATE trip_note_photos SET visible = 0 WHERE id = ?1").bind(id).run();
  return json(request, env, { ok: true });
}

async function serveTripNoteFile(request, env, url) {
  let objectKey;
  try {
    objectKey = decodeURIComponent(url.pathname.slice(TRIP_NOTE_FILE_PREFIX.length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!objectKey.startsWith("trip-notes/") || objectKey.includes("..")) return new Response("Not found", { status: 404 });
  const row = await env.DB.prepare(`
    SELECT p.id FROM trip_note_photos p JOIN trip_notes n ON n.id = p.note_id AND n.visible = 1
    WHERE p.object_key = ?1 AND p.visible = 1
  `).bind(objectKey).first();
  if (!row) return new Response("Not found", { status: 404 });

  const object = await env.PHOTOS.get(objectKey, { onlyIf: request.headers, range: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

/* ---------- shelf ---------- */

// 书架: movies we watched and games we played together (plus ones we want to). Either person can add,
// edit or remove an entry; an entry can have one cover picture, stored in R2 under shelf/.
// Each person gives their own score, 0.1-5.0 in steps of 0.1 (score_lulu / score_dengdeng, migration
// 0017); a request only ever sets the score of the person sending it (my_score). The older shared
// whole-heart `rating` column is no longer written.
const SHELF_KINDS = new Set(["movie", "game"]);
const SHELF_STATUSES = new Set(["done", "want"]);
const MAX_SHELF_TITLE_LENGTH = 60;
const MAX_SHELF_NOTE_LENGTH = 300;
const MAX_SHELF_COVER_BYTES = 10 * 1024 * 1024;
// Games aren't played in a day: a game can have the months we played it (play_months, migration 0020),
// stored as "2026-03,2026-04,2026-08" — runs of months or scattered ones. done_on then follows the
// last month, so the newest-first order still works.
const MAX_SHELF_PLAY_MONTHS = 120;

function shelfFileUrl(url, objectKey) {
  return `${url.origin}${SHELF_FILE_PREFIX}${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

// Validates the editable fields. Returns { item } or { error }.
function readShelfFields(body) {
  const title = cleanString(body.title);
  const status = cleanString(body.status) || "done";
  const note = cleanString(body.note);
  const doneOn = cleanString(body.done_on);
  if (!title || title.length > MAX_SHELF_TITLE_LENGTH) return { error: `名字需要 1-${MAX_SHELF_TITLE_LENGTH} 个字` };
  if (!SHELF_STATUSES.has(status)) return { error: "状态无效" };
  if (note.length > MAX_SHELF_NOTE_LENGTH) return { error: `感想最多 ${MAX_SHELF_NOTE_LENGTH} 个字` };
  if (doneOn && !/^\d{4}-\d{2}-\d{2}$/.test(doneOn)) return { error: "日期格式无效" };
  // play_months: absent = leave them as they are (pages from before this send none), [] = clear them.
  const hasMonths = Object.hasOwn(body, "play_months");
  const rawMonths = Array.isArray(body.play_months) ? body.play_months : cleanString(body.play_months).split(",").filter(Boolean);
  const months = [...new Set(rawMonths.map(month => cleanString(month)))].sort();
  if (months.length > MAX_SHELF_PLAY_MONTHS) return { error: `最多选 ${MAX_SHELF_PLAY_MONTHS} 个月` };
  if (months.some(month => !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) return { error: "月份格式无效" };
  const playMonths = status === "done" && months.length ? months.join(",") : null;
  // my_score: the sender's own score; absent = leave it as it is, null = clear it.
  const hasScore = Object.hasOwn(body, "my_score");
  const score = body.my_score == null || body.my_score === "" ? null : Number(body.my_score);
  if (hasScore && score !== null && !(Number.isFinite(score) && Math.abs(score * 10 - Math.round(score * 10)) < 1e-6 && score >= 0.1 && score <= 5)) {
    return { error: "评分需要 0.1-5.0 分，最多一位小数" };
  }
  return {
    item: {
      title, status, note,
      done_on: status !== "done" ? null : playMonths ? `${months[months.length - 1]}-01` : doneOn || null,
      ...(hasMonths || status !== "done" ? { play_months: playMonths } : {})
    },
    score: hasScore ? { value: score === null ? null : Math.round(score * 10) / 10 } : null
  };
}

const SHELF_SCORE_COLUMNS = { lulu: "score_lulu", dengdeng: "score_dengdeng" };

async function listShelf(request, env, url, user) {
  const { results } = await env.DB.prepare(`
    SELECT id, kind, title, status, done_on, play_months, score_lulu, score_dengdeng, note, cover_key, created_by, created_at
    FROM shelf_items WHERE visible = 1
    ORDER BY created_at DESC, id DESC
  `).all();
  return json(request, env, {
    me: personOf(env, user),
    items: (results || []).map(({ cover_key: coverKey, ...item }) => ({ ...item, cover: coverKey ? shelfFileUrl(url, coverKey) : null }))
  });
}

async function createShelfItem(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const kind = cleanString(body.kind);
  if (!SHELF_KINDS.has(kind)) return json(request, env, { error: "要放在电影还是游戏？" }, 400);
  const { item, score, error } = readShelfFields(body);
  if (error) return json(request, env, { error }, 400);
  const me = personOf(env, user);
  const scores = { score_lulu: null, score_dengdeng: null };
  if (score && me) scores[SHELF_SCORE_COLUMNS[me]] = score.value;
  const created = { id: crypto.randomUUID(), kind, ...item, ...scores, created_by: me || null, created_at: new Date().toISOString() };
  await env.DB.prepare(`
    INSERT INTO shelf_items (id, kind, title, status, done_on, play_months, score_lulu, score_dengdeng, note, created_by, created_at, visible)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)
  `).bind(created.id, kind, item.title, item.status, item.done_on, item.play_months || null, scores.score_lulu, scores.score_dengdeng, item.note, created.created_by, created.created_at).run();
  return json(request, env, { ok: true, item: { ...created, cover: null } }, 201);
}

async function updateShelfItem(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const id = cleanString(body.id);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的 id" }, 400);
  const { item, score, error } = readShelfFields(body);
  if (error) return json(request, env, { error }, 400);
  const me = personOf(env, user);
  if (score && !me) return json(request, env, { error: "没有认出你是噜噜还是噔噔，不能打分" }, 403);
  const statements = [env.DB.prepare(`
    UPDATE shelf_items SET title = ?2, status = ?3, done_on = ?4, note = ?5
    WHERE id = ?1 AND visible = 1
  `).bind(id, item.title, item.status, item.done_on, item.note)];
  if (Object.hasOwn(item, "play_months")) {
    statements.push(env.DB.prepare("UPDATE shelf_items SET play_months = ?2 WHERE id = ?1 AND visible = 1").bind(id, item.play_months));
  }
  // Only the sender's own score column, chosen from a fixed list.
  if (score) statements.push(env.DB.prepare(`UPDATE shelf_items SET ${SHELF_SCORE_COLUMNS[me]} = ?2 WHERE id = ?1 AND visible = 1`).bind(id, score.value));
  const [result] = await env.DB.batch(statements);
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这一项" }, 404);
  return json(request, env, { ok: true });
}

async function deleteShelfItem(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的 id" }, 400);
  const result = await env.DB.prepare("UPDATE shelf_items SET visible = 0 WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这一项" }, 404);
  return json(request, env, { ok: true });
}

// POST ?id=...&filename=... with the picture as the body sets (or replaces) the cover;
// DELETE ?id=... removes it.
async function uploadShelfCover(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  const filename = cleanString(url.searchParams.get("filename"));
  const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
  const contentType = Object.hasOwn(PHOTO_TYPES, extension) ? PHOTO_TYPES[extension] : "";
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的 id" }, 400);
  if (!contentType) return json(request, env, { error: "暂不支持这种格式，请选择 JPG、PNG、WEBP、GIF 或 AVIF。" }, 415);
  if (!size || !request.body) return json(request, env, { error: "没有收到图片内容" }, 411);
  if (size > MAX_SHELF_COVER_BYTES) return json(request, env, { error: "封面不能超过 10MB。" }, 413);
  const row = await env.DB.prepare("SELECT id FROM shelf_items WHERE id = ?1 AND visible = 1").bind(id).first();
  if (!row) return json(request, env, { error: "没有找到这一项" }, 404);

  const objectKey = `shelf/${crypto.randomUUID()}.${extension === "jpeg" ? "jpg" : extension}`;
  await env.PHOTOS.put(objectKey, request.body, {
    httpMetadata: { contentType, cacheControl: "private, max-age=31536000, immutable" },
    customMetadata: { item: id }
  });
  await env.DB.prepare("UPDATE shelf_items SET cover_key = ?2 WHERE id = ?1 AND visible = 1").bind(id, objectKey).run();
  return json(request, env, { ok: true, cover: shelfFileUrl(url, objectKey) }, 201);
}

async function deleteShelfCover(request, env, url) {
  const id = cleanString(url.searchParams.get("id"));
  if (!id || id.length > 128) return json(request, env, { error: "缺少有效的 id" }, 400);
  const result = await env.DB.prepare("UPDATE shelf_items SET cover_key = NULL WHERE id = ?1 AND visible = 1").bind(id).run();
  if (!result.meta?.changes) return json(request, env, { error: "没有找到这一项" }, 404);
  return json(request, env, { ok: true });
}

// Only the current cover of an entry that is still on the shelf is served.
async function serveShelfFile(request, env, url) {
  let objectKey;
  try {
    objectKey = decodeURIComponent(url.pathname.slice(SHELF_FILE_PREFIX.length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!objectKey.startsWith("shelf/") || objectKey.includes("..")) return new Response("Not found", { status: 404 });
  const row = await env.DB.prepare("SELECT id FROM shelf_items WHERE cover_key = ?1 AND visible = 1").bind(objectKey).first();
  if (!row) return new Response("Not found", { status: 404 });

  const object = await env.PHOTOS.get(objectKey, { onlyIf: request.headers, range: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

/* ---------- custom page layouts ---------- */

// The desktop home page can be rearranged by hand (home-layout.js): each block's position, size and tilt,
// stored as fractions of the page so it scales with the screen. One shared layout per page; DELETE resets it.
const LAYOUT_PAGES = { home: ["wish", "board", "shelf", "clock", "photos", "places", "food", "trip"] };
const MAX_LAYOUT_BYTES = 4096;

function cleanLayout(page, raw) {
  const keys = LAYOUT_PAGES[page];
  const items = raw && typeof raw === "object" && raw.items && typeof raw.items === "object" ? raw.items : null;
  if (!items) return null;
  const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  const refW = Number(raw.refW), refH = Number(raw.refH);
  if (!inRange(refW, 300, 10000) || !inRange(refH, 200, 10000)) return null;
  // Per block: centre (cx, cy) as a fraction of the page, box size (bw, bh) in px on the reference screen
  // (refW × refH), zoom s and tilt r in degrees.
  const clean = {};
  const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;
  for (const key of keys) {
    const item = items[key];
    if (item == null) continue;
    const [cx, cy, bw, bh, s, r] = ["cx", "cy", "bw", "bh", "s", "r"].map(name => Number(item[name]));
    if (!inRange(cx, -0.5, 1.5) || !inRange(cy, -0.5, 1.5) || !inRange(bw, 20, 4000) || !inRange(bh, 20, 4000)
      || !inRange(s, 0.1, 5) || !inRange(r, -180, 180)) return null;
    clean[key] = { cx: round(cx, 4), cy: round(cy, 4), bw: round(bw, 1), bh: round(bh, 1), s: round(s, 3), r: round(r, 1) };
  }
  return Object.keys(clean).length ? { version: 2, refW: Math.round(refW), refH: Math.round(refH), items: clean } : null;
}

async function getLayout(request, env, url) {
  const page = cleanString(url.searchParams.get("page"));
  if (!LAYOUT_PAGES[page]) return json(request, env, { error: "没有这个页面" }, 404);
  const row = await env.DB.prepare("SELECT layout, updated_by, updated_at FROM site_layouts WHERE page = ?1").bind(page).first();
  let layout = null;
  try { layout = row ? JSON.parse(row.layout) : null; } catch { layout = null; }
  return json(request, env, { page, layout, updated_by: row ? row.updated_by : null, updated_at: row ? row.updated_at : null });
}

async function saveLayout(request, env, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  const page = cleanString(body.page);
  if (!LAYOUT_PAGES[page]) return json(request, env, { error: "没有这个页面" }, 404);
  const layout = cleanLayout(page, body.layout);
  if (!layout) return json(request, env, { error: "布局数据无效" }, 400);
  const text = JSON.stringify(layout);
  if (text.length > MAX_LAYOUT_BYTES) return json(request, env, { error: "布局数据太大" }, 413);
  await env.DB.prepare(`
    INSERT INTO site_layouts (page, layout, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(page) DO UPDATE SET layout = excluded.layout, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).bind(page, text, personOf(env, user) || null, new Date().toISOString()).run();
  return json(request, env, { ok: true, layout });
}

async function resetLayout(request, env, url) {
  const page = cleanString(url.searchParams.get("page"));
  if (!LAYOUT_PAGES[page]) return json(request, env, { error: "没有这个页面" }, 404);
  await env.DB.prepare("DELETE FROM site_layouts WHERE page = ?1").bind(page).run();
  return json(request, env, { ok: true });
}

/* ---------- home page look ---------- */

// 换装 (home-theme.js): the home page's background photo and style, shared by both of us. It is one JSON row
// in site_layouts (page = 'home-theme'), so it needs no table of its own; the photo is a web-sized copy in R2
// under home/. DELETE goes back to the built-in photo in matcha green.
const HOME_THEME_PAGE = "home-theme";
const HOME_STYLES = new Set(["matcha", "editorial", "album", "noir", "blush"]);
const HOME_CLOCK_FONTS = new Set(["auto", "classic", "magazine", "thin", "bold", "round", "hand", "script", "typewriter"]);
const HOME_PHOTO_KEY = /^home\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/;
const HOME_SHADE_MAP = /^[0-9a-f]{1152}$/; // 24 × 24 brightness samples of the photo, two hex digits each
const MAX_HOME_PHOTO_BYTES = 10 * 1024 * 1024;

function publicHomeTheme(url, theme) {
  if (!theme) return null;
  const photo = theme.photo ? `${url.origin}${HOME_THEME_FILE_PREFIX}${theme.photo}` : null;
  return { style: theme.style, photo_key: theme.photo || null, photo, focus: theme.focus, zoom: theme.zoom ?? 1, blur: theme.blur, veil: theme.veil, shade: theme.shade, clock: theme.clock };
}

async function readHomeTheme(env) {
  const row = await env.DB.prepare("SELECT layout, updated_by, updated_at FROM site_layouts WHERE page = ?1").bind(HOME_THEME_PAGE).first();
  let theme = null;
  try { theme = row ? JSON.parse(row.layout) : null; } catch { theme = null; }
  return { theme, updated_by: row ? row.updated_by : null, updated_at: row ? row.updated_at : null };
}

async function getHomeTheme(request, env, url) {
  const saved = await readHomeTheme(env);
  return json(request, env, { ...saved, theme: publicHomeTheme(url, saved.theme) });
}

// { style, photo_key, focus: [x, y], zoom, blur, veil, shade, clock } — focus is the point of the photo (in %) that stays in
// view when the screen crops it; zoom is 1 when the photo fills the screen; blur and veil are steps 0-2; shade ({ ratio, map }) says how bright each part of
// the photo is, so the page can choose dark or light text over it without reading the picture; clock
// ({ font, color: "#rrggbb" or null }) is the day counter's own look and may be left out.
async function saveHomeTheme(request, env, url, user) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (bodyError) {
    return jsonBodyError(request, env, bodyError);
  }
  if (!body || typeof body !== "object") return json(request, env, { error: "底片设置无效" }, 400);
  const style = cleanString(body.style);
  const photo = body.photo_key == null ? null : cleanString(body.photo_key);
  const focus = Array.isArray(body.focus) ? body.focus.map(Number) : [];
  const zoom = body.zoom === undefined ? 1 : body.zoom;
  const blur = Number(body.blur), veil = Number(body.veil);
  const ratio = Number(body.shade?.ratio), map = cleanString(body.shade?.map);
  const isStep = value => Number.isInteger(value) && value >= 0 && value <= 2;
  if (!HOME_STYLES.has(style)) return json(request, env, { error: "没有这种风格" }, 400);
  if (!Number.isFinite(zoom) || zoom < 0.1 || zoom > 3
    || focus.length !== 2 || !focus.every(value => value >= 0 && value <= 100) || !isStep(blur) || !isStep(veil)
    || !(ratio >= 0.05 && ratio <= 20) || !HOME_SHADE_MAP.test(map)) {
    return json(request, env, { error: "底片设置无效" }, 400);
  }
  const font = body.clock?.font == null ? "auto" : cleanString(body.clock.font);
  const color = body.clock?.color == null ? null : cleanString(body.clock.color).toLowerCase();
  if (!HOME_CLOCK_FONTS.has(font) || (color !== null && !/^#[0-9a-f]{6}$/.test(color))) {
    return json(request, env, { error: "倒计时的字体或颜色无效" }, 400);
  }
  if (photo !== null && (!HOME_PHOTO_KEY.test(photo) || !(await env.PHOTOS.head(photo)))) {
    return json(request, env, { error: "没有找到这张底片，请重新选一次" }, 400);
  }
  const theme = { version: 1, style, photo, zoom, focus: focus.map(value => Math.round(value * 10) / 10), blur, veil, shade: { ratio: Math.round(ratio * 1000) / 1000, map }, clock: { font, color } };
  await env.DB.prepare(`
    INSERT INTO site_layouts (page, layout, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(page) DO UPDATE SET layout = excluded.layout, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).bind(HOME_THEME_PAGE, JSON.stringify(theme), personOf(env, user) || null, new Date().toISOString()).run();
  return json(request, env, { ok: true, theme: publicHomeTheme(url, theme) });
}

async function resetHomeTheme(request, env) {
  await env.DB.prepare("DELETE FROM site_layouts WHERE page = ?1").bind(HOME_THEME_PAGE).run();
  return json(request, env, { ok: true });
}

// The picture is the body (?filename=...). It is only stored here; saving the theme with its key puts it to use.
async function uploadHomePhoto(request, env, url) {
  const filename = cleanString(url.searchParams.get("filename"));
  const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
  const contentType = Object.hasOwn(PHOTO_TYPES, extension) ? PHOTO_TYPES[extension] : "";
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!contentType) return json(request, env, { error: "暂不支持这种格式，请选择 JPG、PNG、WEBP、GIF 或 AVIF。" }, 415);
  if (!size || !request.body) return json(request, env, { error: "没有收到图片内容" }, 411);
  if (size > MAX_HOME_PHOTO_BYTES) return json(request, env, { error: "底片不能超过 10MB。" }, 413);
  const key = `home/${crypto.randomUUID()}.${extension === "jpeg" ? "jpg" : extension}`;
  await env.PHOTOS.put(key, request.body, {
    httpMetadata: { contentType, cacheControl: "private, max-age=31536000, immutable" }
  });
  return json(request, env, { ok: true, photo_key: key }, 201);
}

// Only the photo in use is served.
async function serveHomePhoto(request, env, url) {
  const key = url.pathname.slice(HOME_THEME_FILE_PREFIX.length);
  const { theme } = HOME_PHOTO_KEY.test(key) ? await readHomeTheme(env) : { theme: null };
  if (!theme || theme.photo !== key) return new Response("Not found", { status: 404 });

  const object = await env.PHOTOS.get(key, { onlyIf: request.headers, range: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

/* ---------- router ---------- */

async function route(request, env, url, user, ctx) {
  const { pathname } = url;
  const method = request.method;

  if (pathname === SESSION_PATH) {
    if (method === "GET") return json(request, env, { ok: true, email: user.email });
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  // Opened as a page (not fetched): Access shows its login screen first, then we send the visitor back.
  if (pathname === LOGIN_PATH) {
    if (method === "GET") return loginRedirect(env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === MESSAGES_PATH) {
    if (method === "GET") return listMessages(request, env);
    if (method === "POST") return createMessage(request, env, user, ctx);
    if (method === "DELETE") return deleteMessage(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PHOTOS_PATH) {
    if (method === "GET") return listPhotos(request, env, url);
    if (method === "POST") return uploadPhoto(request, env, url);
    if (method === "DELETE") return deletePhoto(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PHOTO_RENAME_PATH) {
    if (method === "POST") return renamePhoto(request, env);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PHOTO_CONFIRM_PATH) {
    if (method === "POST") return confirmPhoto(request, env);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname.startsWith(PHOTO_FILE_PREFIX)) {
    if (method === "GET" || method === "HEAD") return servePhotoFile(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PLACES_PATH) {
    if (method === "GET") return listPlaces(request, env);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === WISHES_PATH) {
    if (method === "GET") return listWishes(request, env, user);
    if (method === "POST") return createWish(request, env, user);
    if (method === "DELETE") return deleteWish(request, env, user, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === WISH_CHECK_PATH) {
    if (method === "POST") return checkWish(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === WISH_ALLOWANCE_PATH) {
    if (method === "POST") return changeAllowance(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PINS_PATH) {
    if (method === "GET") return listPins(request, env);
    if (method === "POST") return createPin(request, env, user);
    if (method === "DELETE") return deletePins(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PIN_RESTORE_PATH) {
    if (method === "POST") return restorePin(request, env);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PIN_HIDDEN_PATH) {
    if (method === "POST") return hidePlace(request, env);
    if (method === "DELETE") return unhidePlace(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === FOOD_PATH) {
    if (method === "GET") return listFood(request, env, url, user);
    if (method === "POST") return createFood(request, env, user);
    if (method === "DELETE") return deleteFood(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === FOOD_UPDATE_PATH) {
    if (method === "POST") return updateFood(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === FOOD_PHOTOS_PATH) {
    if (method === "POST") return uploadFoodPhoto(request, env, url);
    if (method === "DELETE") return deleteFoodPhoto(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname.startsWith(FOOD_FILE_PREFIX)) {
    if (method === "GET" || method === "HEAD") return serveFoodFile(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === FEEDBACK_PATH) {
    if (method === "GET") return listFeedback(request, env, user);
    if (method === "POST") return createFeedback(request, env, user);
    if (method === "DELETE") return deleteFeedback(request, env, url, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === FEEDBACK_CHECK_PATH) {
    if (method === "POST") return checkFeedback(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PACKING_PATH) {
    if (method === "GET") return listPacking(request, env, url, user);
    if (method === "POST") return createPacking(request, env, user);
    if (method === "DELETE") return deletePacking(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === PACKING_UPDATE_PATH) {
    if (method === "POST") return updatePacking(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === TRIP_NOTE_PHOTOS_PATH) {
    if (method === "POST") return uploadTripNotePhoto(request, env, url, user);
    if (method === "DELETE") return deleteTripNotePhoto(request, env, url, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname.startsWith(TRIP_NOTE_FILE_PREFIX)) {
    if (method === "GET" || method === "HEAD") return serveTripNoteFile(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === LAYOUT_PATH) {
    if (method === "GET") return getLayout(request, env, url);
    if (method === "POST") return saveLayout(request, env, user);
    if (method === "DELETE") return resetLayout(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === HOME_THEME_PATH) {
    if (method === "GET") return getHomeTheme(request, env, url);
    if (method === "POST") return saveHomeTheme(request, env, url, user);
    if (method === "DELETE") return resetHomeTheme(request, env);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === HOME_THEME_PHOTO_PATH) {
    if (method === "POST") return uploadHomePhoto(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname.startsWith(HOME_THEME_FILE_PREFIX)) {
    if (method === "GET" || method === "HEAD") return serveHomePhoto(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === SHELF_PATH) {
    if (method === "GET") return listShelf(request, env, url, user);
    if (method === "POST") return createShelfItem(request, env, user);
    if (method === "DELETE") return deleteShelfItem(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === SHELF_UPDATE_PATH) {
    if (method === "POST") return updateShelfItem(request, env, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === SHELF_COVER_PATH) {
    if (method === "POST") return uploadShelfCover(request, env, url);
    if (method === "DELETE") return deleteShelfCover(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname.startsWith(SHELF_FILE_PREFIX)) {
    if (method === "GET" || method === "HEAD") return serveShelfFile(request, env, url);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  if (pathname === TRIP_NOTES_PATH) {
    if (method === "GET") return listTripNotes(request, env, url, user);
    if (method === "POST") return createTripNote(request, env, user);
    if (method === "DELETE") return deleteTripNote(request, env, url, user);
    return json(request, env, { error: "Method not allowed" }, 405);
  }

  return json(request, env, { error: "Not found" }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (!isOriginAllowed(request, env)) {
      return json(request, env, { error: "Origin not allowed" }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    try {
      const user = await verifyAccess(request, env);
      if (!user) {
        return json(request, env, { error: "需要先登录", login: `${url.origin}${LOGIN_PATH}` }, 401);
      }
      return await route(request, env, url, user, ctx);
    } catch (error) {
      console.error("API error", error);
      return json(request, env, { error: "服务器暂时无法处理请求" }, 500);
    }
  }
};
