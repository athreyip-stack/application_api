import { call, toast, loadMeta, state, isDemo } from './api.js';
import overview from './views/overview.js';
import applications from './views/applications.js';
import create from './views/create.js';
import journey from './views/journey.js';
import validation from './views/validation.js';

const views = { overview, applications, create, journey, validation };
const main = document.getElementById('view');
let current = null;

async function route() {
  const name = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'overview';
  const view = views[name] || views.overview;
  document.querySelectorAll('.tabs a').forEach((a) => {
    if (a.dataset.view === (views[name] ? name : 'overview')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (current && current.leave) current.leave();
  current = view;
  main.innerHTML = '';
  await loadMeta();
  await view.render(main);
  document.title = `${view.title} · Application API`;
}

async function health() {
  const el = document.getElementById('health');
  const res = await call('GET', '/api/health');
  el.classList.toggle('up', res.ok);
  el.classList.toggle('down', !res.ok);
  el.querySelector('span').textContent = res.ok ? `${isDemo() ? 'Demo API' : 'API online'} · ${res.body.applications} applications` : 'API offline';
}

document.getElementById('reset').addEventListener('click', async () => {
  if (!confirm('Rebuild the working copy from the original practice data? Changes made in the app will be lost.')) return;
  const res = await call('POST', '/api/reset');
  if (res.ok) {
    state.receipts = [];
    toast(`Working copy rebuilt from practice-data.csv · ${res.body.applications} applications`);
    route();
    health();
  } else {
    toast('Reset failed', true);
  }
});

document.getElementById('demo-chip').hidden = !isDemo();
window.addEventListener('hashchange', route);
window.addEventListener('app:changed', health);
route();
health();
setInterval(health, 15000);
