import * as notes from './notes.js';
import { readFile, changeFile } from './github.js';

const STORE = 'brain-ui.sources';
const $ = (id) => document.getElementById(id);

// Each source is one repo: { label, repo, token }. Loaded data sits beside it
// in memory only; just the settings are stored.
let sources = [];
try { sources = JSON.parse(localStorage.getItem(STORE)) ?? []; } catch { /* start empty */ }
sources = sources.map(withState);
let view = 'today';
let editing = null;

function withState({ label, repo, token }) {
  return { label, repo, token, todo: null, resp: null, error: '', pending: 0, version: 0, queue: Promise.resolve() };
}
function store() {
  localStorage.setItem(STORE, JSON.stringify(sources.map(({ label, repo, token }) => ({ label, repo, token }))));
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node) node[k] = v; else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null && c !== ''));
  return node;
}

/* Loading and saving */

async function load(source) {
  const version = source.version;
  try {
    const [todo, resp] = await Promise.all([
      readFile(source, 'todo.md'),
      readFile(source, 'responsibilities.md').catch((e) => {
        if (e.status === 404) return { text: '' };
        throw e;
      }),
    ]);
    // Skip the answer if a change was made while it was on its way.
    if (source.version === version && !source.pending) source.todo = todo.text;
    source.resp = resp.text;
    source.error = '';
  } catch (e) {
    source.error = e.message;
  }
}

async function loadAll() {
  $('status').textContent = sources.length ? 'Loading…' : '';
  await Promise.all(sources.map(load));
  render();
}

// Shows the change at once, then saves. Saves to one repo run in order.
function save(source, change, message) {
  try { source.todo = change(source.todo); } catch (e) { return fail(source, e); }
  source.pending++;
  source.version++;
  render();
  const job = source.queue.then(() => changeFile(source, 'todo.md', change, message));
  source.queue = job.catch(() => {});
  return job.then(
    (text) => {
      source.pending--;
      if (!source.pending) source.todo = text;
      render();
      return true;
    },
    (e) => { source.pending--; return fail(source, e); },
  );
}

async function fail(source, error) {
  await load(source);
  source.error = `Not saved: ${error.message}`;
  render();
  return false;
}

/* Drawing */

function dueLabel(due, today) {
  if (!notes.isDate(due)) return due;
  if (due === today) return 'Today';
  if (due === notes.addDays(today, 1)) return 'Tomorrow';
  if (due === notes.addDays(today, -1)) return 'Yesterday';
  const [y, m, d] = due.split('-').map(Number);
  const near = due > today && due <= notes.addDays(today, 6);
  const year = due.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  return new Date(y, m - 1, d).toLocaleDateString('en-GB',
    near ? { weekday: 'long' } : { day: 'numeric', month: 'short', year });
}

function taskRow(task) {
  const today = notes.dateString();
  const box = el('input', { type: 'checkbox', checked: task.checked, 'aria-label': `Done: ${task.text}` });
  box.onchange = () => save(task.source, (t) => notes.setChecked(t, task.raw, box.checked, today),
    box.checked ? 'Complete a todo' : 'Reopen a todo');
  const late = !task.checked && notes.isDate(task.due) && task.due < today;
  const meta = el('span', { className: 'meta' },
    sources.length > 1 ? el('span', { className: `tag tag${sources.indexOf(task.source) % 3}` }, task.source.label) : null,
    task.due ? el('span', { className: late ? 'late' : '' }, dueLabel(task.due, today)) : null,
    task.for ? el('span', {}, `Promised to ${task.for}`) : null,
    task.area ? el('span', {}, task.area) : null);
  const open = el('button', { type: 'button', className: 'task' }, el('span', { className: 'text' }, task.text), meta.childNodes.length ? meta : null);
  open.onclick = () => openEditor(task);
  return el('li', { className: task.checked ? 'done' : '' }, el('label', { className: 'check' }, box), open);
}

function section(title, tasks, hint) {
  if (!tasks.length) return null;
  return el('section', {}, el('h2', {}, title, el('span', { className: 'count' }, String(tasks.length))),
    hint ? el('p', { className: 'hint' }, hint) : null,
    el('ul', { className: 'tasks' }, ...tasks.map(taskRow)));
}

const allTasks = () => sources.flatMap((source) =>
  notes.parseTasks(source.todo ?? '').map((t) => ({ ...t, source })));

function drawToday() {
  const p = notes.planDay(allTasks(), notes.dateString());
  const out = [
    section('Overdue', p.overdue, 'Do it, move the date, or drop it.'),
    section('Today', p.today),
    section('Next 7 days', p.week),
    section('Promised to others', p.promises),
    section('No date yet', p.undated, 'Give each one a date, or drop it.'),
  ].filter(Boolean);
  if (!out.length && sources.some((s) => s.todo != null)) {
    out.push(el('p', { className: 'empty' }, p.later.length
      ? 'Nothing for the next 7 days. Later tasks are under All.' : 'No open tasks. Add one above.'));
  }
  return out;
}

function drawAll() {
  const tasks = allTasks();
  const areas = new Map();
  for (const t of tasks.filter((t) => !t.checked)) {
    const key = t.area.toLowerCase();
    if (!areas.has(key)) areas.set(key, []);
    areas.get(key).push(t);
  }
  const out = [...areas].sort(([a], [b]) => (a === '') - (b === '') || a.localeCompare(b))
    .map(([, list]) => section(list[0].area || 'No area', list));
  const done = tasks.filter((t) => t.checked);
  if (done.length) {
    out.push(el('details', {}, el('summary', {}, `Done (${done.length})`),
      el('ul', { className: 'tasks' }, ...done.slice(0, 50).map(taskRow))));
  }
  return out.length ? out : [el('p', { className: 'empty' }, 'No tasks. Add one above.')];
}

function drawAreas() {
  const out = [];
  for (const source of sources) {
    for (const item of notes.parseResponsibilities(source.resp ?? '')) {
      const rows = item.fields.flatMap(({ name, value }) => [el('dt', {}, name),
        el('dd', { className: value ? '' : 'missing' }, value || 'Not decided')]);
      out.push(el('details', { className: 'area' },
        el('summary', {}, item.name,
          sources.length > 1 ? el('span', { className: `tag tag${sources.indexOf(source) % 3}` }, source.label) : null,
          item.section.toLowerCase() !== 'active' ? el('span', { className: 'count' }, item.section) : null),
        item.note ? el('p', {}, item.note) : null, el('dl', {}, ...rows)));
    }
  }
  return out.length
    ? [el('p', { className: 'hint' }, 'To change these, ask Claude or edit responsibilities.md.'), ...out]
    : [el('p', { className: 'empty' }, 'No responsibilities written down yet.')];
}

function drawSettings() {
  return [el('ul', { className: 'repos' }, ...sources.map((source) => {
    const remove = el('button', { type: 'button', className: 'quiet' }, 'Remove');
    remove.onclick = () => {
      if (source.pending) return alert('Still saving. Try again in a moment.');
      if (!confirm(`Remove ${source.label} and its key from this device? The notes stay in GitHub.`)) return;
      sources = sources.filter((s) => s !== source);
      store();
      render();
    };
    return el('li', {}, el('div', {}, el('strong', {}, source.label), el('div', { className: 'meta' }, source.repo)), remove);
  }))];
}

function render() {
  if (!sources.length) view = 'settings';
  for (const b of document.querySelectorAll('nav button')) {
    b.toggleAttribute('aria-current', b.dataset.view === view);
    b.disabled = !sources.length && b.dataset.view !== 'settings';
  }
  $('add').hidden = !sources.length || view === 'settings' || view === 'areas';
  $('connect').hidden = view !== 'settings';
  const select = $('add-source');
  if (select.options.length !== sources.length || [...select.options].some((o, i) => o.text !== sources[i].label)) {
    select.replaceChildren(...sources.map((s, i) => el('option', { value: String(i) }, s.label)));
  }
  $('add-source-field').hidden = sources.length < 2;
  $('errors').replaceChildren(...sources.filter((s) => s.error).map((s) => el('p', {}, s.error)));
  $('status').textContent = sources.some((s) => s.pending) ? 'Saving…' : '';
  $('main').replaceChildren(...{ today: drawToday, all: drawAll, areas: drawAreas, settings: drawSettings }[view]());
  $('area-list').replaceChildren(...[...new Set(allTasks().map((t) => t.area).filter(Boolean))].map((a) => el('option', { value: a })));
}

/* Forms */

const fields = (form) => Object.fromEntries(['text', 'due', 'area', 'for'].map((k) => [k, form.elements[k].value.trim()]));

$('add').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const task = fields(form);
  if (!task.text) return;
  const source = sources[Number($('add-source').value)] ?? sources[0];
  if (source.todo == null) {
    source.error = `${source.label} hasn't loaded, so nothing was added. Refresh and try again.`;
    return render();
  }
  const keep = $('add-source').value;
  form.reset();
  $('add-source').value = keep;
  const ok = await save(source, (t) => notes.addTask(t, task), 'Add a todo');
  if (!ok && !form.elements.text.value) for (const k in task) form.elements[k].value = task[k]; // don't lose what was typed
};

function openEditor(task) {
  editing = task;
  const form = $('edit-form');
  for (const k of ['text', 'area', 'for']) form.elements[k].value = task[k];
  form.elements.due.value = notes.isDate(task.due) ? task.due : '';
  $('edit').showModal();
}

$('edit-form').onsubmit = (event) => {
  event.preventDefault();
  const task = editing;
  const changes = fields(event.target);
  if (!changes.text) return;
  $('edit').close();
  save(task.source, (t) => notes.updateTask(t, task.raw, changes), 'Edit a todo');
};
$('edit-cancel').onclick = () => $('edit').close();
$('edit-delete').onclick = () => {
  const task = editing;
  if (!confirm(`Delete "${task.text}"?`)) return;
  $('edit').close();
  save(task.source, (t) => notes.removeTask(t, task.raw), 'Delete a todo');
};

$('connect').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const repo = form.elements.repo.value.trim()
    .replace(/^https:\/\/github\.com\//i, '').replace(/\/+$/, '').replace(/\.git$/, '');
  const message = $('connect-message');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return void (message.textContent = 'Write the repo as owner/name.');
  if (sources.some((s) => s.repo.toLowerCase() === repo.toLowerCase())) {
    return void (message.textContent = 'That repo is already connected. Remove it first to change its key.');
  }
  const source = withState({ label: form.elements.label.value.trim(), repo, token: form.elements.token.value.trim() });
  message.textContent = 'Checking…';
  form.elements.submit.disabled = true;
  await load(source);
  form.elements.submit.disabled = false;
  if (source.error) return void (message.textContent = source.error);
  message.textContent = '';
  form.reset();
  sources.push(source);
  store();
  view = 'today';
  render();
};

for (const b of document.querySelectorAll('nav button')) b.onclick = () => { view = b.dataset.view; render(); scrollTo(0, 0); };
$('refresh').onclick = loadAll;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('edit').open) loadAll();
});

render();
loadAll();
