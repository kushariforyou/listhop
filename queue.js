import { CATEGORIES, FB_CATEGORIES, suggestCategory, facebookCategory } from './categories.js';

const $ = (id) => document.getElementById(id);
const call = async (type, extra = {}) => {
  const r = await chrome.runtime.sendMessage({ type, ...extra });
  if (!r?.ok) throw new Error(r?.error || 'Something went wrong');
  return r.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const CONDITIONS = [['', 'Not stated'], ['new', 'New'], ['usedlikenew', 'Used - Like new'], ['usedgood', 'Used - Good'], ['usedfair', 'Used - Fair']];
const FB_CONDITION = { new: 'new', used_like_new: 'usedlikenew', used_good: 'usedgood', used_fair: 'usedfair' };
const PRICE_TYPES = [['FIXED', 'Fixed price'], ['GIVE_AWAY', 'Free'], ['CONTACT', 'Please contact'], ['SWAP_TRADE', 'Swap / trade']];
const NAME = { kijiji: 'Kijiji', facebook: 'Facebook' };
const dest = (i) => i.to || 'kijiji';
const source = (i) => (dest(i) === 'kijiji' ? 'facebook' : 'kijiji');
const learnKey = (l) => (l.kijijiCategory ? `k${l.kijijiCategory}` : l.fbCategory);

let queue = [];
let learned = {};                          // category on one site -> the one you chose last time on the other
let history = [];                          // what was copied where, and when
const views = new Map();                   // id -> { node, status }

// ---------- reading the original listings ----------
async function readListing(item) {
  const fromKijiji = source(item) === 'kijiji';
  const id = fromKijiji ? item.id.slice(1) : item.id;
  if (fromKijiji && !item.url.startsWith('https://www.kijiji.ca/v-')) throw new Error('This is not a Kijiji ad address.');
  const tab = await chrome.tabs.create({ url: fromKijiji ? item.url : `https://www.facebook.com/marketplace/item/${id}/`, active: false });
  try {
    const until = Date.now() + 40000;
    while (Date.now() < until) {
      await sleep(700);
      const r = await chrome.tabs.sendMessage(tab.id, { type: 'extract', id }).catch(() => null);
      if (r?.listing) return r.listing;
      if (r?.error === 'login') throw new Error('Facebook is signed out. Sign in, then retry.');
      if (r?.error) throw new Error('Could not read this listing. It may have been removed.');
    }
    throw new Error(`${NAME[source(item)]} took too long to load.`);
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
}
function firstDraft(l, to) {
  const max = to === 'kijiji' ? 64 : 99;
  return {
    title: l.title.length > max ? l.title.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max) : l.title,
    description: l.description || '',
    priceType: l.amount === 0 ? 'GIVE_AWAY' : 'FIXED',
    price: l.amount > 0 ? String(l.amount) : '',
    condition: FB_CONDITION[l.condition] || (CONDITIONS.some(([v]) => v === l.condition) ? l.condition : ''),
    categoryId: to === 'facebook'
      ? learned[learnKey(l)] || facebookCategory(l.kijijiCategory)
      : suggestCategory(l.title) || learned[learnKey(l)] || ''
  };
}
let loading = false;
async function loadNew() {
  if (loading) return;
  loading = true;
  try {
    let item;
    while ((item = queue.find((i) => i.status === 'new'))) {
      let patch;
      try {
        const listing = await readListing(item);
        patch = { status: 'ready', listing, edit: firstDraft(listing, dest(item)) };
      } catch (e) { patch = { status: 'error', error: e.message }; }
      await call('patch', { id: item.id, patch });
      await refresh();
    }
  } finally { loading = false; }
}

// ---------- drawing ----------
const missing = (e, to) => [
  !e.title.trim() && 'a title', !e.categoryId && 'a category',
  e.priceType === 'FIXED' && !(Number(e.price) > 0) && 'a price',
  to === 'facebook' && !e.condition && 'a condition'
].filter(Boolean);

function select(options, value, props) {
  const s = el('select', props);
  for (const [v, t] of options) s.append(el('option', { value: v, textContent: t }));
  s.value = value; return s;
}
function categorySelect(value, to) {
  if (to === 'facebook') {
    const s = el('select');
    s.append(el('option', { value: '', textContent: 'Choose…' }));
    for (const [g, names] of FB_CATEGORIES) {
      const og = el('optgroup', { label: g });
      names.forEach((n) => og.append(el('option', { value: n, textContent: n })));
      s.append(og);
    }
    s.value = value; return s;
  }
  const s = el('select');
  s.append(el('option', { value: '', textContent: 'Choose…' }));
  const groups = new Map();
  for (const [id, name] of CATEGORIES) {
    const [g, leaf] = name.includes(' > ') ? name.split(' > ') : ['General', name];
    if (!groups.has(g)) { const og = el('optgroup', { label: g }); groups.set(g, og); s.append(og); }
    groups.get(g).append(el('option', { value: id, textContent: leaf }));
  }
  s.value = value; return s;
}

// Has this, or something with the same title, already been copied to or from the destination?
function duplicate(item) {
  const same = (h) => h.titles.some((t) => [item.listing.title, item.edit.title].some((x) => x.trim().toLowerCase() === t.trim().toLowerCase()));
  const date = (h) => new Date(h.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const last = [...history].reverse();
  const again = last.find((h) => h.to === dest(item) && h.id === item.id);
  if (again) return `You already copied this to ${NAME[again.to]} on ${date(again)}.`;
  const back = last.find((h) => h.to === source(item) && same(h));
  return back ? `You copied this from ${NAME[dest(item)]} on ${date(back)}, so it may already be listed there.` : '';
}

function draw(item) {
  const to = dest(item), site = NAME[to];
  const thumb = item.listing?.photos?.[0] || item.thumb;
  const pic = el('div', {}, thumb ? el('img', { className: 'thumb', src: thumb, alt: '' }) : el('div', { className: 'thumb' }));
  if (item.listing) {
    const n = item.listing.photos?.length || 0;
    pic.append(el('div', { className: 'count', textContent: n > 10 ? `first 10 of ${n} photos` : `${n} photo${n === 1 ? '' : 's'}` }));
  }
  const label = { new: `Reading from ${NAME[source(item)]}…`, ready: 'Ready', filling: `Open on ${site} now`, posted: `Submitted to ${site}`, skipped: 'Skipped', error: item.error }[item.status];
  const status = el('span', { className: `status ${item.status}`, textContent: label });
  const acts = el('span');
  if (item.status === 'error') acts.append(el('button', { className: 'plain', textContent: 'Retry', onclick: () => call('patch', { id: item.id, patch: { status: 'new' } }) }));
  if (['posted', 'skipped'].includes(item.status)) acts.append(el('button', { className: 'plain', textContent: 'Queue again', onclick: () => call('patch', { id: item.id, patch: { status: 'ready' } }) }));
  if (item.status !== 'filling') acts.append(el('button', { className: 'plain', textContent: 'Remove', ariaLabel: `Remove ${item.title || 'listing'}`, onclick: () => call('remove', { ids: [item.id] }) }));
  const body = el('div', { className: 'body' }, el('div', { className: 'top' }, el('span', {}, el('span', { className: 'route', textContent: `${NAME[source(item)]} → ${site}` }), status), acts));

  if (item.status === 'ready') {
    const e = item.edit, l = item.listing;
    const title = el('input', { value: e.title, maxLength: to === 'kijiji' ? 64 : 99 });
    const category = categorySelect(e.categoryId, to);
    const cond = select(to === 'facebook' ? [['', 'Choose…'], ...CONDITIONS.slice(1)] : CONDITIONS, e.condition);
    const type = select(to === 'facebook' ? PRICE_TYPES.slice(0, 2) : PRICE_TYPES, e.priceType);
    const price = el('input', { value: e.price, type: 'number', min: '1', step: 'any', inputMode: 'decimal' });
    const desc = el('textarea', { value: e.description });
    const hint = el('p', { className: 'hint' });
    const priceBox = el('label', {}, 'Amount', price);
    const titleBox = el('label', { className: 'wide' }, '', title);
    const sync = () => {
      const m = missing(e, to);
      titleBox.firstChild.textContent = `Title (${title.value.length}/${title.maxLength})`;
      status.textContent = m.length ? `Needs ${m.join(' and ')}` : 'Ready';
      status.classList.toggle('error', !!m.length);
      priceBox.hidden = e.priceType !== 'FIXED';
      title.classList.toggle('need', m.includes('a title'));
      category.classList.toggle('need', m.includes('a category'));
      price.classList.toggle('need', m.includes('a price'));
      cond.classList.toggle('need', m.includes('a condition'));
      hint.textContent = [
        duplicate(item),
        l.isOwner === false && 'This is not one of your own listings. Only post it if you have the right to.',
        source(item) === 'kijiji' && !item.mine && 'Make sure this is your own ad before posting it.',
        to === 'kijiji' && l.title.length > 64 && 'The title was cut to Kijiji’s 64-character limit.'
      ].filter(Boolean).join(' ');
      hint.hidden = !hint.textContent;
      footer();
    };
    let timer;
    const change = (key, input) => input.addEventListener('input', () => {
      e[key] = input.value;
      sync();
      clearTimeout(timer);
      const save = () => { views.get(item.id).save = null; return call('patch', { id: item.id, patch: { edit: { ...e } } }); };
      views.get(item.id).save = save;
      timer = setTimeout(save, 300);
      if (key === 'categoryId' && learnKey(l) && input.value) { learned[learnKey(l)] = input.value; chrome.storage.local.set({ learned }); }
    });
    Object.entries({ title, categoryId: category, condition: cond, priceType: type, price, description: desc }).forEach(([k, i]) => change(k, i));
    body.append(el('div', { className: 'fields' }, titleBox,
      el('label', { className: 'half' }, `${site} category`, category), el('label', { className: 'half' }, 'Condition', cond),
      el('label', { className: 'half' }, 'Price', type), Object.assign(priceBox, { className: 'half' }), hint,
      el('label', { className: 'wide' }, 'Description', desc)));
    sync();
  } else body.append(el('h2', { textContent: item.edit?.title || item.title || 'Listing' }));
  return el('li', { className: `item ${item.status === 'ready' ? '' : 'done'}` }, pic, body);
}

function footer() {
  const ready = queue.filter((i) => i.status === 'ready');
  const ok = ready.filter((i) => !missing(i.edit, dest(i)).length).length;
  const filling = queue.some((i) => i.status === 'filling');
  const wait = queue.filter((i) => i.status === 'new').length;
  $('foot').hidden = !queue.length;
  $('start').disabled = !ok && !filling;
  $('start').textContent = filling ? 'Go to the open ad' : ok > 1 ? 'Fill first ad' : 'Fill ad';
  $('summary').textContent = [`${ok} ready`, ready.length - ok && `${ready.length - ok} need details`, wait && `${wait} loading`].filter(Boolean).join(', ');
  $('clear').hidden = !queue.some((i) => ['posted', 'skipped'].includes(i.status));
}
async function refresh() {
  const s = await chrome.storage.local.get({ queue: [], learned: {}, history: [] });
  ({ learned, history } = s);
  // Keep the live edit objects of rows on screen, so typing is never overwritten.
  queue = s.queue.map((i) => { const v = views.get(i.id); return v && v.status === i.status ? v.item : i; });
  for (const [id, v] of views) if (!queue.some((i) => i.id === id)) { v.node.remove(); views.delete(id); }
  queue.forEach((item, n) => {
    const v = views.get(item.id);
    if (!v || v.status !== item.status) {
      const entry = { item, status: item.status };
      views.set(item.id, entry);
      entry.node = draw(item);
      v ? v.node.replaceWith(entry.node) : null;
    }
    const node = views.get(item.id).node;
    if ($('list').children[n] !== node) $('list').insertBefore(node, $('list').children[n] || null);
  });
  $('empty').hidden = !!queue.length;
  footer();
}

$('start').onclick = async () => {
  await Promise.all([...views.values()].map((v) => v.save?.()));   // flush unsaved typing
  await call('start');
};
$('clear').onclick = () => call('remove', { ids: queue.filter((i) => ['posted', 'skipped'].includes(i.status)).map((i) => i.id) });
chrome.storage.onChanged.addListener(async (c, area) => { if (area === 'local' && c.queue) { await refresh(); loadNew(); } });
await refresh();
loadNew();
