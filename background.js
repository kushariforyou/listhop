// Keeps the queue and hands listings to the Kijiji tab. All queue writes go through here, one at a time.
const QUEUE_PAGE = chrome.runtime.getURL('queue.html');
let chain = Promise.resolve();
const locked = (fn) => (chain = chain.then(fn, fn));

const getQueue = async () => (await chrome.storage.local.get({ queue: [] })).queue;
const setQueue = (queue) => chrome.storage.local.set({ queue });
const getRun = async () => (await chrome.storage.session.get({ run: null })).run;
const setRun = (run) => chrome.storage.session.set({ run });

const editQueue = (fn) => locked(async () => {
  const q = await getQueue();
  await setQueue(fn(q) || q);
});
const patchItem = (id, patch) => editQueue((q) => q.map((i) => (i.id === id ? { ...i, ...patch } : i)));

async function openQueue() {
  const tabs = await chrome.tabs.query({ url: QUEUE_PAGE });
  if (tabs[0]) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else await chrome.tabs.create({ url: QUEUE_PAGE });
}
chrome.action.onClicked.addListener(openQueue);

const canFill = (i) => i.status === 'ready' && i.edit.title.trim() && i.edit.categoryId
  && (i.edit.priceType !== 'FIXED' || Number(i.edit.price) > 0);

async function openNext(tabId) {
  const next = (await getQueue()).find(canFill);
  if (!next) { await setRun(null); return { done: true }; }
  const url = `https://www.kijiji.ca/p-post-ad.html?categoryId=${encodeURIComponent(next.edit.categoryId)}`;
  let tab;
  if (tabId != null) {
    // Claim the listing before navigating, so the new page finds it.
    await setRun({ tabId, id: next.id, state: 'filling' });
    tab = await chrome.tabs.update(tabId, { url, active: true });
  } else {
    tab = await chrome.tabs.create({ url: 'about:blank' });
    await setRun({ tabId: tab.id, id: next.id, state: 'filling' });
    await chrome.tabs.update(tab.id, { url });
  }
  await patchItem(next.id, { status: 'filling' });
  return { done: false };
}

const remaining = async () => (await getQueue()).filter(canFill).length;

async function imageData(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.fbcdn.net')) throw new Error('Unexpected photo address');
  const r = await fetch(u.href);
  if (!r.ok) throw new Error(`Photo download failed (${r.status})`);
  const type = r.headers.get('content-type') || 'image/jpeg';
  const bytes = new Uint8Array(await r.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type, base64: btoa(s) };
}

const handlers = {
  async enqueue({ items }) {
    await editQueue((q) => {
      for (const it of items) {
        const old = q.find((x) => x.id === it.id);
        if (old && ['new', 'ready', 'filling'].includes(old.status)) continue;
        q = q.filter((x) => x.id !== it.id);
        q.push({ id: it.id, status: 'new', title: it.title || '', thumb: it.thumb || '' });
      }
      return q;
    });
    await openQueue();
  },
  patch: ({ id, patch }) => patchItem(id, patch),
  remove: ({ ids }) => editQueue((q) => q.filter((i) => !ids.includes(i.id))),
  async start() {
    const run = await getRun();
    const tab = run && await chrome.tabs.get(run.tabId).catch(() => null);
    if (tab) {
      await chrome.windows.update(tab.windowId, { focused: true });
      const midAd = run.state !== 'posted' && /^https:\/\/([\w-]+\.)*kijiji\.ca\//.test(tab.url || tab.pendingUrl || '');
      if (midAd) { await chrome.tabs.update(tab.id, { active: true }); return { already: true }; }
      await release(run);               // finished, or that tab has gone somewhere else
      return openNext(run.state === 'posted' ? tab.id : null);
    }
    if (run) await release(run);
    return openNext(null);
  },
  openQueue,
  image: ({ url }) => imageData(url),

  // From the Kijiji tab
  async job(_m, tabId) {
    const run = await getRun();
    if (!run || run.tabId !== tabId) return null;
    const item = (await getQueue()).find((i) => i.id === run.id);
    return item ? { item, state: run.state, remaining: await remaining() } : null;
  },
  async setState({ state }, tabId) {
    const run = await getRun();
    if (run?.tabId === tabId) await setRun({ ...run, state });
  },
  async posted(_m, tabId) {
    const run = await getRun();
    if (run?.tabId !== tabId) return;
    await patchItem(run.id, { status: 'posted', postedAt: Date.now() });
    await setRun({ ...run, state: 'posted' });
  },
  async next({ skip }, tabId) {
    const run = await getRun();
    if (run?.tabId !== tabId) return { done: true };
    if (skip) await patchItem(run.id, { status: 'skipped' });
    return openNext(tabId);
  },
  async stop(_m, tabId) {
    const run = await getRun();
    if (run?.tabId === tabId) await release(run);
  }
};

async function release(run) {
  await editQueue((q) => q.map((i) => (i.id === run.id && i.status === 'filling' ? { ...i, status: 'ready' } : i)));
  await setRun(null);
}
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const run = await getRun();
  if (run?.tabId === tabId) await release(run);
});
// The Kijiji tab does not survive a browser restart, so neither should "filling".
chrome.runtime.onStartup.addListener(() => editQueue((q) => q.map((i) => (i.status === 'filling' ? { ...i, status: 'ready' } : i))));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = Object.hasOwn(handlers, msg.type) && handlers[msg.type];
  if (!h) return;
  h(msg, sender.tab?.id).then((r) => reply({ ok: true, value: r }), (e) => reply({ ok: false, error: e.message }));
  return true;
});

// 1.0.0 left some prices blank. Fill those in for listings already in the queue.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason !== 'update') return;
  editQueue((q) => q.map((i) => (i.edit?.priceType === 'FIXED' && !i.edit.price && i.listing?.amount > 0
    ? { ...i, edit: { ...i.edit, price: String(i.listing.amount) } } : i)));
});
