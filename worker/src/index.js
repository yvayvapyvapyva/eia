// eia-api — общий Cloudflare Worker для Mini Apps.
//
// Один запрос на запуск делает всё:
//   1) проверяет подпись Telegram initData;
//   2) проверяет подписку пользователя на общий канал;
//   3) отправляет отчёт о запуске (в фоне, не задерживая ответ).
//
// Маршрут:
//   POST /v1/<project>/launch
//   { initData: string, report?: string|null, force?: boolean }
//
// Проект задаётся путём. Токены ботов — только в секретах Worker.
// Канал один на все проекты: CHANNEL_ID и SUBSCRIBE_URL в переменных.

const PROJECT_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const JSON_TYPE = "application/json; charset=utf-8";

// Резервный кэш на случай, если KV не подключён. Живёт в пределах изолята.
const memCache = new Map();

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return preflight(request, env, url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true });
    }

    const m = url.pathname.match(/^\/v1\/([a-z0-9_-]+)\/launch$/);
    if (m && request.method === "POST") return launch(request, env, ctx, m[1]);

    return json({ ok: false, error: "not_found" }, 404);
  },
};

async function launch(request, env, ctx, project) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return corsJson(request, env, project, { allowed: false, error: "bad_json" }, 400);
  }

  const initData = typeof body.initData === "string" ? body.initData : "";
  if (!initData) {
    return corsJson(request, env, project, { allowed: false, error: "no_init_data" }, 401);
  }

  const cfg = projectConfig(env, project);
  if (!cfg.webappToken) {
    console.error("eia-api: no webapp token for project " + project);
    return corsJson(request, env, project, { allowed: false, error: "server_config" }, 500);
  }

  let user;
  try {
    user = await validateInitData(initData, cfg.webappToken, env);
  } catch (e) {
    return corsJson(request, env, project, { allowed: false, error: "invalid_init_data" }, 401);
  }

  let access;
  try {
    access = await checkMembership(user.id, cfg, env, body.force === true);
  } catch (e) {
    console.warn("eia-api: membership failed for " + project + ": " + e.message);
    access = { allowed: false, status: "error", error: "telegram_unavailable" };
  }

  // Отчёт не должен влиять на доступ. Отправляем в фоне после проверки,
  // чтобы в тексте при желании можно было видеть итоговый статус.
  const reportText = typeof body.report === "string" ? body.report : "";
  if (reportText.trim()) {
    const p = sendReport(reportText, project, cfg, env)
      .catch((e) => console.warn("eia-api: report failed for " + project + ": " + e.message));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
  }

  const result = {
    allowed: !!access.allowed,
    status: access.status || "unknown",
  };
  if (access.error) result.error = access.error;
  if (!access.allowed) result.subscribeUrl = env.SUBSCRIBE_URL || "";

  return corsJson(request, env, project, result, access.error ? 502 : 200);
}

// ── конфигурация проекта ────────────────────────────────────────────
function projectKey(project) {
  return project.toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

function projectConfig(env, project) {
  const k = projectKey(project);
  const webappToken = env["WEBAPP_BOT_TOKEN_" + k] || env.WEBAPP_BOT_TOKEN || "";

  // Бот-админ канала и бот для отчётов могут быть одним ботом. Если отдельный
  // REPORT_BOT_TOKEN не задан, отчёты отправляются токеном админа канала.
  const channelToken = env.CHANNEL_BOT_TOKEN || webappToken;

  return {
    webappToken,
    channelToken,
    reportToken: env["REPORT_BOT_TOKEN_" + k]
      || env.REPORT_BOT_TOKEN
      || channelToken
      || "",
    reportChat: env["REPORT_CHAT_ID_" + k] || env.REPORT_CHAT_ID || "",
  };
}

// ── initData ────────────────────────────────────────────────────────
async function validateInitData(initData, botToken, env) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) throw new Error("no_hash");

  const pairs = [];
  for (const [key, value] of params) {
    if (key !== "hash") pairs.push([key, value]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([key, value]) => key + "=" + value).join("\n");

  const secret = await hmac(utf8("WebAppData"), utf8(botToken));
  const signature = await hmac(secret, utf8(dataCheckString));
  if (!safeEqual(hex(signature), hash.toLowerCase())) throw new Error("bad_hash");

  const authDate = Number(params.get("auth_date"));
  const maxAge = Number(env.MAX_AUTH_AGE_SECONDS || 86400);
  if (!isFinite(authDate) || authDate <= 0) throw new Error("no_auth_date");
  if (Date.now() / 1000 - authDate > maxAge) throw new Error("expired");

  let user = null;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch (e) {}
  if (!user || !isFinite(Number(user.id))) throw new Error("no_user");
  return user;
}

async function hmac(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

function utf8(value) {
  return new TextEncoder().encode(value);
}

function hex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── подписка на канал ───────────────────────────────────────────────
async function checkMembership(userId, cfg, env, force) {
  const chatId = env.CHANNEL_ID;
  if (!cfg.channelToken || !chatId) throw new Error("server_config");

  const cacheKey = "member:" + userId;
  if (!force) {
    const cached = await cacheGet(env, cacheKey);
    if (cached) return cached;
  }

  const api = "https://api.telegram.org/bot" + cfg.channelToken
    + "/getChatMember?chat_id=" + encodeURIComponent(chatId)
    + "&user_id=" + encodeURIComponent(userId);

  const res = await fetchTimeout(api, {}, 6000);
  const data = await res.json().catch(() => null);

  if (!data || !data.ok) {
    const desc = (data && data.description) || "";
    // Пользователь, которого Telegram ещё не видел в канале, — не подписчик.
    if (/user not found|participant/i.test(desc)) {
      const value = { allowed: false, status: "left" };
      await cacheSet(env, cacheKey, value, 30);
      return value;
    }
    throw new Error(desc || "telegram_error");
  }

  const r = data.result || {};
  const allowed = r.status === "creator"
    || r.status === "administrator"
    || r.status === "member"
    || (r.status === "restricted" && r.is_member === true);

  const value = { allowed, status: r.status || "unknown" };
  // Успех кэшируем недолго: после отписки доступ должен отваливаться
  // в пределах минуты даже без force.
  await cacheSet(env, cacheKey, value, allowed ? 60 : 30);
  return value;
}

// ── отчёты ──────────────────────────────────────────────────────────
async function sendReport(text, project, cfg, env) {
  if (!cfg.reportToken || !cfg.reportChat) throw new Error("report_config");

  let clean = String(text).replace(/\u0000/g, "").trim();
  if (!clean) return;
  clean = "[" + project + "]\n" + clean;
  const max = 4096;
  if (clean.length > max) clean = clean.slice(0, max - 1) + "…";

  const api = "https://api.telegram.org/bot" + cfg.reportToken + "/sendMessage";
  const base = {
    chat_id: cfg.reportChat,
    text: clean,
    disable_web_page_preview: true,
  };

  let res = await fetchTimeout(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.assign({}, base, { parse_mode: "HTML" })),
  }, 8000);

  // Если HTML в отчёте оказался битым — повторяем обычным текстом,
  // чтобы отчёт не потерялся из-за одной ссылки.
  if (!res.ok) {
    const plain = clean.replace(/<[^>]*>/g, "");
    res = await fetchTimeout(api, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, base, { text: plain })),
    }, 8000);
  }

  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("report_http_" + res.status + (t ? ": " + t.slice(0, 200) : ""));
  }
}

// ── кэш подписки ────────────────────────────────────────────────────
async function cacheGet(env, key) {
  if (env.ACCESS_CACHE) {
    try {
      return await env.ACCESS_CACHE.get(key, { type: "json" });
    } catch (e) {}
  }
  const item = memCache.get(key);
  if (!item) return null;
  if (item.expires <= Date.now()) {
    memCache.delete(key);
    return null;
  }
  return item.value;
}

async function cacheSet(env, key, value, ttl) {
  if (env.ACCESS_CACHE) {
    try {
      await env.ACCESS_CACHE.put(key, JSON.stringify(value), { expirationTtl: ttl });
      return;
    } catch (e) {}
  }
  memCache.set(key, { value, expires: Date.now() + ttl * 1000 });
}

// ── сеть и ответы ───────────────────────────────────────────────────
async function fetchTimeout(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({ "content-type": JSON_TYPE }, headers),
  });
}

function corsHeaders(request, env, project) {
  const origin = request.headers.get("Origin") || "";
  const key = projectKey(project);
  const raw = env["ALLOWED_ORIGINS_" + key] || env.ALLOWED_ORIGINS || "*";
  const list = String(raw).split(",").map((s) => s.trim()).filter(Boolean);

  let allow = "";
  if (!origin) allow = "*";
  else if (list.includes("*")) allow = origin;
  else if (list.includes(origin)) allow = origin;
  else return null;

  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function corsJson(request, env, project, data, status = 200) {
  const headers = corsHeaders(request, env, project);
  if (!headers) return json({ allowed: false, error: "origin_not_allowed" }, 403);
  return json(data, status, headers);
}

function preflight(request, env, url) {
  const m = url.pathname.match(/^\/v1\/([a-z0-9_-]+)\/launch$/);
  const project = m ? m[1] : "";
  const headers = corsHeaders(request, env, project);
  if (!headers) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers });
}

// Для локальных тестов проверки подписи; Wrangler использует default export.
export { validateInitData };
