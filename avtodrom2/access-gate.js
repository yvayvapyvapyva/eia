// access-gate.js — блокирующая проверка подписки на канал.
//
// Включается через window.EIA_CONFIG:
//   gate: true, apiBase: 'https://eia-api.<account>.workers.dev'
//
// Пока гейт выключен, require() сразу запускает приложение.
// Один POST /v1/<project>/launch одновременно проверяет подписку
// и отправляет отчёт о запуске (см. worker/).
(function () {
  'use strict';

  const cfg = window.EIA_CONFIG || {};
  const apiBase = String(cfg.apiBase || '').replace(/\/+$/, '');
  const project = String(cfg.project || 'avtodrom');
  const enabled = !!(cfg.gate && apiBase);

  if (!enabled) {
    window.AccessGate = {
      enabled: false,
      require: function (fn) { try { fn(); } catch (e) {} },
      requireAsync: function () { return Promise.resolve(); },
      report: function () { return Promise.resolve(); },
    };
    return;
  }

  const CSS = [
    '#eiaGate{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:18px;',
    'background:rgba(10,12,16,.94);color:#e8ebf2;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;',
    '-webkit-user-select:none;user-select:none;}',
    '#eiaGate[hidden]{display:none}',
    '.eia-gate-card{width:min(380px,100%);box-sizing:border-box;background:#181c24;border:1px solid rgba(255,255,255,.14);',
    'border-radius:16px;padding:24px 22px;text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.55);}',
    '.eia-gate-logo{font-size:34px;line-height:1;margin-bottom:10px}',
    '.eia-gate-card h2{margin:0 0 10px;font-size:18px;line-height:1.25}',
    '.eia-gate-text{color:#98a0b3;font-size:13px;line-height:1.5;margin:0 0 16px;white-space:pre-line}',
    '.eia-gate-actions{display:flex;flex-direction:column;gap:8px;margin-top:6px}',
    '.eia-gate-actions[hidden]{display:none}',
    '.eia-gate-btn{font:inherit;font-size:13px;color:#e8ebf2;padding:10px 14px;border-radius:10px;',
    'border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);cursor:pointer;touch-action:manipulation}',
    '.eia-gate-btn.primary{background:#ff8a3d;border-color:#ff8a3d;color:#1a1200;font-weight:600}',
    '.eia-gate-btn:active{transform:translateY(1px)}',
    '.eia-gate-spinner{width:26px;height:26px;margin:4px auto 14px;border:3px solid rgba(255,255,255,.18);',
    'border-top-color:#ff8a3d;border-radius:50%;animation:eiaSpin .8s linear infinite}',
    '.eia-gate-spinner[hidden]{display:none}',
    '@keyframes eiaSpin{to{transform:rotate(360deg)}}',
    '.eia-gate-note{margin-top:12px;color:#98a0b3;font-size:11.5px;line-height:1.4}',
  ].join('');

  let root = null, titleEl = null, textEl = null, spinnerEl = null;
  let actionsEl = null, actionsErrEl = null, subscribeBtn = null, retryBtn = null, noteEl = null;
  let granted = false;
  let checking = false;
  let reportSent = false;
  let onAllowed = null;
  let subscribeUrl = String(cfg.subscribeUrl || '');

  function ensureDom() {
    if (root) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    root = document.createElement('div');
    root.id = 'eiaGate';
    root.hidden = true;
    root.innerHTML =
      '<div class="eia-gate-card">' +
        '<div class="eia-gate-logo">🏁</div>' +
        '<h2 id="eiaGateTitle">Проверяем доступ</h2>' +
        '<p id="eiaGateText" class="eia-gate-text"></p>' +
        '<div id="eiaGateSpinner" class="eia-gate-spinner"></div>' +
        '<div id="eiaGateActions" class="eia-gate-actions" hidden>' +
          '<button id="eiaGateSubscribe" class="eia-gate-btn primary">Подписаться</button>' +
        '</div>' +
        '<div id="eiaGateActionsError" class="eia-gate-actions" hidden>' +
          '<button id="eiaGateRetry" class="eia-gate-btn">Повторить</button>' +
        '</div>' +
        '<div id="eiaGateNote" class="eia-gate-note"></div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(root);

    titleEl = document.getElementById('eiaGateTitle');
    textEl = document.getElementById('eiaGateText');
    spinnerEl = document.getElementById('eiaGateSpinner');
    actionsEl = document.getElementById('eiaGateActions');
    actionsErrEl = document.getElementById('eiaGateActionsError');
    subscribeBtn = document.getElementById('eiaGateSubscribe');
    retryBtn = document.getElementById('eiaGateRetry');
    noteEl = document.getElementById('eiaGateNote');

    subscribeBtn.addEventListener('click', openSubscribe);
    retryBtn.addEventListener('click', function () { runCheck(); });
  }

  function showChecking() {
    ensureDom();
    root.hidden = false;
    titleEl.hidden = false;
    titleEl.textContent = 'Проверяем доступ';
    textEl.textContent = 'Приложение работает только для подписчиков канала КОЛЕСО ВОЖДЕНИЕ.';
    spinnerEl.hidden = false;
    actionsEl.hidden = true;
    actionsErrEl.hidden = true;
    noteEl.textContent = '';
  }

  function showDenied(url) {
    ensureDom();
    if (url) subscribeUrl = String(url);
    root.hidden = false;
    titleEl.hidden = true;
    titleEl.textContent = '';
    textEl.textContent = 'Приложение работает только для подписчиков канала КОЛЕСО ВОЖДЕНИЕ.';
    spinnerEl.hidden = true;
    actionsEl.hidden = false;
    actionsErrEl.hidden = true;
    subscribeBtn.hidden = !subscribeUrl;
    const restart = 'После подписки запустите приложение заново.';
    noteEl.textContent = subscribeUrl
      ? restart
      : restart + ' Ссылка на канал не настроена. Сообщите администратору.';
  }

  function showError(message) {
    ensureDom();
    root.hidden = false;
    titleEl.hidden = false;
    titleEl.textContent = 'Не удалось проверить доступ';
    textEl.textContent = message;
    spinnerEl.hidden = true;
    actionsEl.hidden = true;
    actionsErrEl.hidden = false;
    noteEl.textContent = '';
  }

  function showNoTelegram() {
    ensureDom();
    root.hidden = false;
    titleEl.hidden = false;
    titleEl.textContent = 'Откройте через Telegram';
    textEl.textContent = 'Проверка подписки работает только внутри Telegram. ' +
      'Откройте Mini App из бота.';
    spinnerEl.hidden = true;
    actionsEl.hidden = true;
    actionsErrEl.hidden = false;
    noteEl.textContent = '';
  }

  function hideGate() {
    if (root) root.hidden = true;
  }

  function openSubscribe() {
    if (!subscribeUrl) return;
    const wa = window.Telegram && window.Telegram.WebApp;
    try {
      if (wa && typeof wa.openTelegramLink === 'function') wa.openTelegramLink(subscribeUrl);
      else if (wa && typeof wa.openLink === 'function') wa.openLink(subscribeUrl);
      else window.open(subscribeUrl, '_blank', 'noopener');
    } catch (e) {
      try { window.open(subscribeUrl, '_blank', 'noopener'); } catch (e2) {}
    }
  }

  function waitForTelegram(timeoutMs) {
    return new Promise(function (resolve) {
      const started = Date.now();
      const tick = function () {
        const wa = window.Telegram && window.Telegram.WebApp;
        if (wa && wa.initData) { resolve(wa); return; }
        if (Date.now() - started >= timeoutMs) { resolve(wa || null); return; }
        setTimeout(tick, 200);
      };
      tick();
    });
  }

  // Запущено ли приложение внутри Telegram? В обычном браузере SDK Telegram
  // тоже присутствует (vendor/telegram-web-app.js), но initData пустой, а
  // platform = 'unknown'. В этом случае проверка подписки не нужна — пускаем
  // сразу, как при выключенном гейте.
  function launchedInTelegram() {
    try {
      const wa = window.Telegram && window.Telegram.WebApp;
      if (!wa) return false;
      if (wa.initData) return true;
      const platform = String(wa.platform || '');
      return !!platform && platform !== 'unknown';
    } catch (e) { return false; }
  }

  function grantAndRun() {
    granted = true;
    hideGate();
    const fn = onAllowed;
    onAllowed = null;
    if (fn) { try { fn(); } catch (e) { console.error(e); } }
  }

  function buildReportMeta() {
    try {
      return typeof window.buildReportMeta === 'function' ? window.buildReportMeta() : null;
    } catch (e) { return null; }
  }

  // Ждём проверку версии (если приложение её использует): при редиректе
  // на ?v=... не делаем лишний запрос доступа и не отправляем второй отчёт.
  function waitVersionCheck() {
    const p = window.__versionCheck || window.__padVersionCheck;
    if (!p || typeof p.then !== 'function') return Promise.resolve();
    return p.then(function () {
      if (window.__versionWillReload || window.__padVersionWillReload) {
        return new Promise(function () {});
      }
    });
  }

  async function runCheck() {
    if (granted || checking) return;
    checking = true;

    try {
      await waitVersionCheck();

      // Обычный браузер (не Telegram) — проверка подписки не нужна.
      if (!launchedInTelegram()) {
        grantAndRun();
        return;
      }

      showChecking();

      let wa = null;
      try {
        wa = await waitForTelegram(8000);
      } catch (e) {}

      if (!wa || !wa.initData) {
        showNoTelegram();
        return;
      }

      const meta = reportSent ? null : buildReportMeta();
      let res = null;
      try {
        res = await fetch(apiBase + '/v1/' + encodeURIComponent(project) + '/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            initData: wa.initData,
            meta: meta,
          }),
        });
      } catch (e) {
        showError('Нет связи с сервером проверки. Проверьте интернет и попробуйте ещё раз.');
        return;
      }

      // Запрос дошёл до сервера: повторные проверки уже без отчёта,
      // чтобы не спамить при возврате из канала.
      reportSent = true;

      let data = null;
      try { data = await res.json(); } catch (e) {}

      if (data && data.allowed === true) {
        grantAndRun();
        return;
      }

      if (data && data.error === 'telegram_unavailable') {
        showError('Telegram временно недоступен. Попробуйте ещё раз через минуту.');
        return;
      }
      if (data && data.error === 'no_init_data') {
        showNoTelegram();
        return;
      }
      if (data && data.error === 'invalid_init_data') {
        showError('Не удалось проверить данные Telegram. Перезапустите приложение.');
        return;
      }
      if (data && data.allowed === false) {
        showDenied(data.subscribeUrl || subscribeUrl);
        return;
      }

      showError('Сервер проверки ответил неожиданно. Попробуйте ещё раз.');
    } finally {
      checking = false;
    }
  }

  // Дополнительный отчёт без UI (например, загрузка сцены в PAD).
  // Использует тот же /launch: воркер проверит доступ и отправит meta.
  function sendReportMeta(meta) {
    return waitForTelegram(8000).then(function (wa) {
      if (!wa || !wa.initData) return;
      return fetch(apiBase + '/v1/' + encodeURIComponent(project) + '/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: wa.initData, meta: meta || null }),
      });
    }).catch(function () {});
  }

  function requireAccess(fn) {
    if (granted) {
      try { fn(); } catch (e) { console.error(e); }
      return;
    }
    onAllowed = fn;
    runCheck();
  }

  window.AccessGate = {
    enabled: true,
    require: requireAccess,
    requireAsync: function () {
      return new Promise(function (resolve) { requireAccess(resolve); });
    },
    report: sendReportMeta,
    check: runCheck,
  };
})();
