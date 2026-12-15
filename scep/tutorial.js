/* ============================================================
   ОБУЧЕНИЕ И СПРАВКА:
   - приветственный экран с порядком действий при первом запуске;
   - окно «Контакты / Как пользоваться»;
   - ссылка на канал администратора через Telegram SDK.
   ============================================================ */

const SEEN_KEY = 'scep.tutorial.v1.seen';

export function createTutorial() {
  const $ = id => document.getElementById(id);
  const tutorialOverlay = $('tutorialOverlay');
  const helpOverlay = $('helpOverlay');
  const helpBtn = $('helpBtn');
  const helpClose = $('helpClose');
  const tutorialClose = $('tutorialClose');
  const tutorialStart = $('tutorialStart');
  const howtoBtn = $('howtoBtn');

  function openTutorial() {
    if (tutorialOverlay) tutorialOverlay.classList.add('open');
  }
  function closeTutorial() {
    if (tutorialOverlay) tutorialOverlay.classList.remove('open');
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
  }
  function openHelp() { helpOverlay.classList.add('open'); }
  function closeHelp() { helpOverlay.classList.remove('open'); }

  if (tutorialStart) tutorialStart.addEventListener('click', closeTutorial);
  if (tutorialClose) tutorialClose.addEventListener('click', closeTutorial);
  if (tutorialOverlay) tutorialOverlay.addEventListener('click', e => {
    if (e.target === tutorialOverlay) closeTutorial();
  });

  helpBtn.addEventListener('click', openHelp);
  helpClose.addEventListener('click', closeHelp);
  helpOverlay.addEventListener('click', e => { if (e.target === helpOverlay) closeHelp(); });
  if (howtoBtn) howtoBtn.addEventListener('click', () => { closeHelp(); openTutorial(); });

  document.querySelectorAll('#helpBody .tgLink').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      const url = a.getAttribute('href');
      try {
        if (window.Telegram && Telegram.WebApp && Telegram.WebApp.openTelegramLink) Telegram.WebApp.openTelegramLink(url);
      } catch (err) { window.open(url, '_blank'); }
    });
  });

  /* первый запуск: показываем обучение один раз */
  let seen = false;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { seen = false; }
  if (!seen) openTutorial();

  return { openTutorial, closeTutorial, openHelp, closeHelp };
}
