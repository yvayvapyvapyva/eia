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
    };
    return;
  }

  const CSS = [
    '#eiaGate{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:18px;',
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
  let actionsEl = null, actionsErrEl = null, subscribeBtn = null, checkBtn = null, retryBtn = null, noteEl = null;
  let granted = false;
  let checking = false;
  let started = false;
  let reportSent = false;
  let onAllowed = null;
  let subscribeUrl = String(cfg.subscribeUrl || '');
  let recheckTimer = 0;
  let lastAutoCheck = 0;
  const AUTO_CHECK_MS = 60000;   // фоновая перепроверка, пока приложение открыто
  const AUTO_CHECK_MIN_GAP = 3000; // не дёргаем сервер на каждый focus подряд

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
          '<button id="eiaGateCheck" class="eia-gate-btn">Я подписался</button>' +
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
    checkBtn = document.getElementById('eiaGateCheck');
    retryBtn = document.getElementById('eiaGateRetry');
    noteEl = document.getElementById('eiaGateNote');

    subscribeBtn.addEventListener('click', openSubscribe);
    checkBtn.addEventListener('click', function () { runCheck(true); });
    retryBtn.addEventListener('click', function () { runCheck(true); });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) scheduleRecheck(true);
    });
    window.addEventListener('focus', function () { scheduleRecheck(true); });
  }

  function showChecking() {
    ensureDom();
    root.hidden = false;
    titleEl.textContent = 'Проверяем доступ';
    textEl.textContent = 'Проверяем подписку на канал…';
    spinnerEl.hidden = false;
    actionsEl.hidden = true;
    actionsErrEl.hidden = true;
    noteEl.textContent = '';
  }

  function showDenied(url) {
    ensureDom();
    if (url) subscribeUrl = String(url);
    root.hidden = false;
    titleEl.textContent = 'Нужна подписка';
    textEl.textContent = 'Чтобы пользоваться приложением, подпишитесь на канал. ' +
      'После подписки вернитесь сюда и нажмите «Я подписался».';
    spinnerEl.hidden = true;
    actionsEl.hidden = false;
    actionsErrEl.hidden = true;
    subscribeBtn.hidden = !subscribeUrl;
    noteEl.textContent = subscribeUrl ? '' : 'Ссылка на канал не настроена. Сообщите администратору.';
  }

  function showError(message) {
    ensureDom();
    root.hidden = false;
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

  // force=true — проверка с обходом серверного кэша (возврат из канала).
  // force=false — фоновая, может взять кэш.
  function scheduleRecheck(force) {
    if (checking || !started) return;
    if (!granted && (!root || root.hidden)) return;
    const now = Date.now();
    if (now - lastAutoCheck < AUTO_CHECK_MIN_GAP) return;
    lastAutoCheck = now;
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(function () {
      if (checking || document.hidden) return;
      runCheck(!!force, { silent: true });
    }, 500);
  }

  // Отзыв доступа: гасим кинематический реплей и входы, чтобы машина
  // не продолжала ехать под заблокирующим окном.
  function revokeAccess() {
    granted = false;
    try {
      const R = window.Replay;
      if (R && (R.isPlaying?.() || R.isPaused?.())) R.stopPlayback();
    } catch (e) {}
    try {
      if (typeof keys !== 'undefined') for (const k in keys) keys[k] = false;
    } catch (e) {}
    try {
      if (typeof touchThrottle !== 'undefined') touchThrottle = 0;
      if (typeof touchSteerEnabled !== 'undefined') touchSteerEnabled = false;
    } catch (e) {}
    try {
      if (typeof CAR !== 'undefined' && CAR) { CAR.v = 0; CAR.steer = 0; }
    } catch (e) {}
    try {
      if (typeof syncDvThrottle === 'function') syncDvThrottle();
    } catch (e) {}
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

  function buildReport() {
    try {
      return typeof window.buildLaunchReport === 'function' ? window.buildLaunchReport() : null;
    } catch (e) { return null; }
  }

  async function runCheck(force, opts) {
    if (checking) return;
    const silent = !!(opts && opts.silent);
    checking = true;

    try {
      // Фоновая проверка уже пущенного приложения не показывает спиннер.
      if (!silent || !granted) showChecking();

      let wa = null;
      try {
        wa = await waitForTelegram(8000);
      } catch (e) {}

      if (!wa || !wa.initData) {
        if (silent && granted) return;
        showNoTelegram();
        return;
      }

      const report = reportSent ? null : buildReport();
      let res = null;
      try {
        res = await fetch(apiBase + '/v1/' + encodeURIComponent(project) + '/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            initData: wa.initData,
            report: report,
            force: !!force,
          }),
        });
      } catch (e) {
        // Фоновая проверка не должна выкидывать из приложения из-за сети.
        if (silent && granted) return;
        showError('Нет связи с сервером проверки. Проверьте интернет и попробуйте ещё раз.');
        return;
      }

      // Запрос дошёл до сервера: повторные проверки уже без отчёта,
      // чтобы не спамить при нажатии «Я подписался».
      reportSent = true;

      let data = null;
      try { data = await res.json(); } catch (e) {}

      if (data && data.allowed === true) {
        granted = true;
        hideGate();
        const fn = onAllowed;
        onAllowed = null;
        if (fn) { try { fn(); } catch (e) { console.error(e); } }
        return;
      }

      if (data && data.error === 'telegram_unavailable') {
        if (silent && granted) return;
        showError('Telegram временно недоступен. Попробуйте ещё раз через минуту.');
        return;
      }
      if (data && data.error === 'no_init_data') {
        if (granted) revokeAccess();
        showNoTelegram();
        return;
      }
      if (data && data.error === 'invalid_init_data') {
        if (granted) revokeAccess();
        showError('Не удалось проверить данные Telegram. Перезапустите приложение.');
        return;
      }
      if (data && data.allowed === false) {
        if (granted) revokeAccess();
        showDenied(data.subscribeUrl || subscribeUrl);
        return;
      }

      if (silent && granted) return;
      showError('Сервер проверки ответил неожиданно. Попробуйте ещё раз.');
    } finally {
      checking = false;
    }
  }

  function requireAccess(fn) {
    started = true;
    if (granted) {
      try { fn(); } catch (e) { console.error(e); }
      return;
    }
    onAllowed = fn;
    runCheck(false);
  }

  window.AccessGate = {
    enabled: true,
    require: requireAccess,
    check: function () { return runCheck(true, { silent: granted }); },
  };

  // Пока приложение открыто, раз в минуту тихо проверяем подписку.
  // Возврат из канала дополнительно проверяется через focus/visibility
  // с обходом серверного кэша.
  setInterval(function () {
    if (started && granted && !document.hidden && !checking) {
      runCheck(false, { silent: true });
    }
  }, AUTO_CHECK_MS);
})();
