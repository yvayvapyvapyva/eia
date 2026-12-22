// eia-api — общий Cloudflare Worker для Mini Apps.
//
// Один запрос на запуск делает всё:
//   1) проверяет подпись Telegram initData;
//   2) проверяет подписку пользователя на общий канал;
//   3) отправляет отчёт о запуске (в фоне, не задерживая ответ).
//
// Маршрут:
//   POST /v1/<project>/launch
//   { initData: string, meta?: object|null }
//
// Проект задаётся путём. Токены ботов — только в секретах Worker.
// Канал один на все проекты: CHANNEL_ID и SUBSCRIBE_URL в переменных.

const PROJECT_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const JSON_TYPE = "application/json; charset=utf-8";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return preflight(request, env, url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true });
    }

    const m = url.pathname.match(/^\/v1\/([a-z0-9_-]+)\/launch$/);
    if (m && request.method === "POST") return launch(request, env, ctx, m[1]);

    const web = url.pathname.match(/^\/v1\/([a-z0-9_-]+)\/web-report$/);
    if (web && request.method === "POST") return webReport(request, env, ctx, web[1]);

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
    access = await checkMembership(user.id, cfg, env);
  } catch (e) {
    console.warn("eia-api: membership failed for " + project + ": " + e.message);
    access = { allowed: false, status: "error", error: "telegram_unavailable" };
  }

  // Отчёт собирается здесь, из проверенного initData и структурированной
  // мета-информации. Клиентский текст отчёта больше не принимаем.
  const meta = body.meta && typeof body.meta === "object" ? normalizeMeta(body.meta) : null;
  if (meta) {
    const reportText = buildReportText(project, user, meta, request, access);
    // Для вьювера верхний тег отчёта — [VIEWER], а не [pad].
    const reportTag = project === "pad" && meta.mode === "viewer" ? "VIEWER" : project;
    const p = sendReport(reportText, project, cfg, env, reportTag)
      .then((messageId) => {
        // Нативная метка на карте — только при запуске вьювера.
        // Отчёты о сценах (sceneId) не сопровождаем отдельной геометкой.
        if (project === "pad" && meta.mode === "viewer" && !meta.sceneId
            && meta.lat != null && meta.lon != null) {
          return sendReportLocation(meta, cfg, env, messageId);
        }
      })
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

// ── анонимный отчёт вьювера из браузера ─────────────────────────────
// Без initData: вне Telegram его нет. Отчёт нужен только как факт запуска.
async function webReport(request, env, ctx, project) {
  if (project !== "pad") {
    return corsJson(request, env, project, { ok: false, error: "not_found" }, 404);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return corsJson(request, env, project, { ok: false, error: "bad_json" }, 400);
  }

  const meta = normalizeMeta(body.meta && typeof body.meta === "object" ? body.meta : {});
  const cfg = projectConfig(env, project);
  const reportText = buildWebReportText(project, meta, request);
  const p = sendReport(reportText, project, cfg, env, "VIEWER WEB")
    .then((messageId) => {
      if (meta.lat != null && meta.lon != null) {
        return sendReportLocation(meta, cfg, env, messageId);
      }
    })
    .catch((e) => console.warn("eia-api: web report failed for " + project + ": " + e.message));
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);

  return corsJson(request, env, project, { ok: true }, 200);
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
async function checkMembership(userId, cfg, env) {
  const chatId = env.CHANNEL_ID;
  if (!cfg.channelToken || !chatId) throw new Error("server_config");

  const api = "https://api.telegram.org/bot" + cfg.channelToken
    + "/getChatMember?chat_id=" + encodeURIComponent(chatId)
    + "&user_id=" + encodeURIComponent(userId);

  const res = await fetchTimeout(api, {}, 6000);
  const data = await res.json().catch(() => null);

  if (!data || !data.ok) {
    const desc = (data && data.description) || "";
    // Пользователь, которого Telegram ещё не видел в канале, — не подписчик.
    if (/user not found|participant/i.test(desc)) {
      return { allowed: false, status: "left" };
    }
    throw new Error(desc || "telegram_error");
  }

  const r = data.result || {};
  const allowed = r.status === "creator"
    || r.status === "administrator"
    || r.status === "member"
    || (r.status === "restricted" && r.is_member === true);

  return { allowed, status: r.status || "unknown" };
}

// ── отчёты ──────────────────────────────────────────────────────────
// Мета-данные приходят от клиента и являются аналитикой, а не доверенными
// данными. Идентичность пользователя берётся только из initData.
function normalizeMeta(src) {
  const s = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const n = (v, min, max) => {
    if (v == null || v === "") return null;
    const x = typeof v === "number" ? v : Number(v);
    return Number.isFinite(x) && x >= min && x <= max ? x : null;
  };
  let startLink = s(src.startLink, 800);
  if (startLink && !/^https:\/\/t\.me\//.test(startLink)) startLink = "";
  return {
    platform: s(src.platform, 20),
    version: s(src.version, 20),
    chatType: s(src.chatType, 20),
    chatInstance: s(src.chatInstance, 64),
    screen: s(src.screen, 20),
    language: s(src.language, 20),
    device: s(src.device, 80),
    tz: s(src.tz, 40),
    mode: s(src.mode, 20),
    sceneId: s(src.sceneId, 16),
    sceneName: s(src.sceneName, 80),
    source: s(src.source, 20),
    page: s(src.page, 200),
    referrer: s(src.referrer, 300),
    lat: n(src.lat, -90, 90),
    lon: n(src.lon, -180, 180),
    accuracy: n(src.accuracy, 0, 100000),
    startLink: startLink,
  };
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildReportText(project, user, meta, request, access) {
  const nameRaw = [user.first_name, user.last_name].filter(Boolean).join(" ") || "аноним";  let name = escapeHtml(nameRaw);
  if (typeof user.photo_url === "string" && /^https?:\/\//i.test(user.photo_url)) {
    name = '<a href="' + escapeHtml(user.photo_url) + '">' + name + "</a>";
  }

  const idPart = "ID " + escapeHtml(user.id);
  let userPart = name;
  if (user.username) userPart += ", @" + escapeHtml(user.username);
  userPart += ", " + idPart;

  const tags = [];
  if (user.is_premium) tags.push("Premium");
  if (user.is_bot) tags.push("Бот");
  if (user.added_to_attachment_menu) tags.push("Меню вложений");
  if (tags.length) userPart += " | " + tags.join(" · ");

  const titles = {
    avtodrom: ["🚗", "АВТОДРОМ"],
    scep: ["🚀", "СЦЕПЛЕНИЕ 3D"],
    pad: ["🚦", "PAD"],
    ekzlist: ["📋", "ЭКЗЛИСТ"],
  };
  // Вьювер — отдельный сценарий, а не PAD с пометкой режима:
  // в отчёте он должен выглядеть как самостоятельный запуск.
  const isViewer = project === "pad" && meta.mode === "viewer";
  if (isViewer) titles.pad = ["👁", "VIEWER"];
  const [icon, title] = titles[project] || ["📱", project.toUpperCase()];
  const lines = [icon + " " + title + ": " + userPart];

  if (meta.mode && !isViewer) lines.push("mode: " + escapeHtml(meta.mode));
  if (meta.startLink) {
    const link = escapeHtml(meta.startLink);
    lines.push("ссылка: <a href=\"" + link + "\">" + link + "</a>");
  }
  if (meta.sceneId) {
    const scene = meta.sceneName ? meta.sceneName + " (" + meta.sceneId + ")" : meta.sceneId;
    const source = meta.source ? " · " + meta.source : "";
    lines.push("scene: " + escapeHtml(scene + source));
  }
  if (isViewer && meta.lat != null && meta.lon != null) {
    const accuracy = meta.accuracy != null && meta.accuracy > 0
      ? " (±" + Math.round(meta.accuracy) + " м)"
      : "";
    lines.push("gps: " + meta.lat.toFixed(5) + ", " + meta.lon.toFixed(5) + accuracy);
  }

  let accessText = "неизвестно";
  if (access) {
    if (access.error) accessText = "ошибка проверки (" + access.error + ")";
    else if (access.allowed) accessText = "подписан (" + (access.status || "member") + ")";
    else accessText = "не подписан (" + (access.status || "left") + ")";
  }
  lines.push("доступ: " + escapeHtml(accessText));

  const chat = [meta.chatType, meta.chatInstance, meta.platform];
  if (meta.version) chat.push("WebApp " + meta.version);
  const chatPart = chat.filter(Boolean).join(" · ");
  if (chatPart) lines.push("chat: " + escapeHtml(chatPart));

  const device = [meta.screen, meta.language, meta.device].filter(Boolean).join(",");
  if (device) lines.push("d:" + escapeHtml(device));

  const cf = request && request.cf;
  const geo = [
    cf && cf.country,
    cf && cf.city,
    (cf && cf.timezone) || meta.tz,
  ].filter(Boolean).join(" · ");
  if (geo) lines.push("geo: " + escapeHtml(geo));

  lines.push(new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC");
  return lines.join("\n");
}

// Отчёт о запуске вьювера в браузере: без пользователя и проверки подписки.
function buildWebReportText(project, meta, request) {
  const titles = {
    pad: ["👁", "VIEWER (WEB)"],
  };
  const [icon, title] = titles[project] || ["📱", project.toUpperCase() + " (WEB)"];
  const lines = [icon + " " + title + ": браузер, без Telegram"];
  lines.push("доступ: без проверки");

  const device = [meta.screen, meta.language, meta.device].filter(Boolean).join(",");
  if (device) lines.push("d:" + escapeHtml(device));

  const cf = request && request.cf;
  const geo = [
    cf && cf.country,
    cf && cf.city,
    (cf && cf.timezone) || meta.tz,
  ].filter(Boolean).join(" · ");
  if (geo) lines.push("geo: " + escapeHtml(geo));

  if (meta.lat != null && meta.lon != null) {
    const accuracy = meta.accuracy != null && meta.accuracy > 0
      ? " (±" + Math.round(meta.accuracy) + " м)"
      : "";
    lines.push("gps: " + meta.lat.toFixed(5) + ", " + meta.lon.toFixed(5) + accuracy);
  }
  if (meta.page) lines.push("page: " + escapeHtml(meta.page));
  if (meta.referrer) lines.push("ref: " + escapeHtml(meta.referrer));

  lines.push(new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC");
  return lines.join("\n");
}

async function sendReport(text, project, cfg, env, tag) {
  if (!cfg.reportToken || !cfg.reportChat) throw new Error("report_config");

  let clean = String(text).replace(/\u0000/g, "").trim();
  if (!clean) return null;
  clean = "[" + (tag || project) + "]\n" + clean;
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
  const data = await res.json().catch(() => null);
  return data && data.result && data.result.message_id ? data.result.message_id : null;
}

// Нативная геометка Telegram отдельным сообщением-ответом на отчёт.
async function sendReportLocation(meta, cfg, env, replyMessageId) {
  if (!cfg.reportToken || !cfg.reportChat) throw new Error("report_config");
  if (!meta || meta.lat == null || meta.lon == null) return;

  const payload = {
    chat_id: cfg.reportChat,
    latitude: meta.lat,
    longitude: meta.lon,
  };
  if (meta.accuracy != null && meta.accuracy > 0) {
    payload.horizontal_accuracy = Math.min(1500, Math.max(0, Math.round(meta.accuracy)));
  }
  if (replyMessageId) {
    payload.reply_parameters = {
      message_id: replyMessageId,
      allow_sending_without_reply: true,
    };
  }

  const api = "https://api.telegram.org/bot" + cfg.reportToken + "/sendLocation";
  const res = await fetchTimeout(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  }, 8000);
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("location_http_" + res.status + (t ? ": " + t.slice(0, 200) : ""));
  }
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
  const m = url.pathname.match(/^\/v1\/([a-z0-9_-]+)\/(?:launch|web-report)$/);
  const project = m ? m[1] : "";
  const headers = corsHeaders(request, env, project);
  if (!headers) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers });
}

// Для локальных тестов проверки подписи; Wrangler использует default export.
export { validateInitData };
