// Cloudflare Worker для www.ainstruktor.ru: 301 на основной домен.
// Маршрут: www.ainstruktor.ru/* -> www-redirect.
addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  url.protocol = 'https:';
  url.hostname = 'ainstruktor.ru';
  event.respondWith(Response.redirect(url.toString(), 301));
});
