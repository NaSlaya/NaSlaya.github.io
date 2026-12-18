'use strict';

const menu = document.querySelector('.menu');
const nav = document.getElementById('main-nav');
function setOpen(state) {
  menu.setAttribute('aria-expanded', String(state));
  menu.setAttribute('aria-label', state ? 'Close navigation' : 'Open navigation');
  nav.classList.toggle('is-open', state);
}
document.documentElement.classList.add('interactive');
menu.addEventListener('click', () => {
  const opening = !nav.classList.contains('is-open');
  setOpen(opening);
  if (opening) nav.querySelector('a').focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('is-open')) {
    setOpen(false);
    menu.focus();
  }
});
for (const event of ['click', 'focusin']) {
  document.addEventListener(event, e => {
    if (!nav.contains(e.target) && !menu.contains(e.target)) setOpen(false);
  });
}
matchMedia('(min-width: 961px)').addEventListener('change', () => setOpen(false));

const views = document.querySelector('.views');
if (views) {
  const categories = document.querySelector('.categories');
  const buttons = views.querySelectorAll('button');
  function layout(value) {
    categories.classList.toggle('compact', value === 'list');
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === value)));
  }
  try { layout(localStorage.getItem('mw-layout') || 'grid'); } catch {}
  buttons.forEach(b => b.addEventListener('click', () => {
    layout(b.dataset.view);
    try { localStorage.setItem('mw-layout', b.dataset.view); } catch {}
  }));
  views.hidden = false;
  // Keep bookmarks from the original portfolio useful.
  const legacy = { '#contact': 'contact.html', '#approach': 'about.html#approach' };
  if (legacy[location.hash]) location.replace(legacy[location.hash]);
}
const copy = document.querySelector('[data-copy]');
if (copy) {
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    const response = copy.nextElementSibling;
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      response.textContent = 'Email copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(copy.previousElementSibling);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      response.textContent = 'Email selected. Use Copy on your device.';
    }
  });
}
const film = document.getElementById('film');
if (film) {
  const bar = document.querySelector('.chapters');
  const chapters = [...bar.querySelectorAll('button')];
  bar.hidden = false;
  for (const button of chapters) {
    button.addEventListener('click', () => {
      film.currentTime = Number(button.dataset.seek);
      film.play().catch(() => film.focus());
    });
  }
  film.addEventListener('timeupdate', () => {
    chapters.forEach((b, i) => {
      const here = film.currentTime >= Number(b.dataset.seek)
        && film.currentTime < Number(chapters[i+1]?.dataset.seek || film.duration);
      if (here) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  });
}
const studio = document.querySelector('.studio');
if (studio) {
  const links = [...studio.querySelectorAll('.gallery-links a')];
  const slides = [...studio.querySelectorAll('article')];
  function selectRoom() {
    const index = Math.max(0, links.findIndex(a => a.hash === location.hash));
    slides.forEach((slide, i) => {
      slide.hidden = index !== i;
      if (i === index) links[i].setAttribute('aria-current', 'true');
      else links[i].removeAttribute('aria-current');
    });
  }
  selectRoom();
  links.forEach(a => a.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    history.replaceState(null, '', a.hash);
    selectRoom();
  }));
  window.addEventListener('hashchange', selectRoom);
}
