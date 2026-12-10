// config.js — настройки общего API и гейта подписки.
//
// Пока воркер не задеплоен, гейт выключен: приложение работает как раньше,
// а отчёты идут на старый report_proxy.
//
// После деплоя worker/:
//   1. впишите apiBase (URL из wrangler deploy);
//   2. поставьте gate: true;
//   3. при необходимости задайте subscribeUrl (иначе возьмётся из воркера).
window.EIA_CONFIG = {
  apiBase: '',                    // например: https://eia-api.<account>.workers.dev
  project: 'avtodrom',
  gate: false,                    // true — перед запуском проверять подписку
  subscribeUrl: '',               // https://t.me/...
};
