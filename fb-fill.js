// Fills Facebook's "Item for sale" form. Only acts in the tab ListHop opened for it.
(async () => {
  const { call, sleep, waitFor, panel, fillText, fillPhotos } = __lh;
  const job = await call('job', { site: 'facebook' }).catch(() => null);
  if (!job) return;
  const { item } = job;
  const ui = panel(job);
  const CREATE = /^\/marketplace\/create/;
  const CONDITION = { new: 'New', usedlikenew: 'Used - Like New', usedgood: 'Used - Good', usedfair: 'Used - Fair' };

  const labelled = (name) => [...document.querySelectorAll('label')].find((l) => l.innerText.split('\n')[0].trim() === name);
  const field = (name) => labelled(name)?.querySelector('input,textarea');
  const seen = (e) => e.getClientRects().length > 0;

  const ask = () => {
    ui.clear();
    ui.say('This tab has left the listing form. Did you publish it?');
    ui.button('Yes, published', ui.posted, true);
    ui.button('Reopen the form', () => { location.href = '/marketplace/create/item'; });
    ui.button('Skip this one', () => ui.next(true));
    ui.button('Stop', ui.stop);
  };
  if (!CREATE.test(location.pathname)) {
    if (job.state === 'posted' || (job.state === 'submitted' && /^\/marketplace\/(you|item)/.test(location.pathname))) return ui.posted();
    if (/login|checkpoint/.test(location.pathname)) { ui.say('Sign in to Facebook, then press Reopen the form.'); ui.button('Reopen the form', () => { location.href = '/marketplace/create/item'; }, true); ui.button('Stop', ui.stop); return; }
    return ask();
  }

  // Facebook's menus are not real <select>s: open one, then click the entry by its name.
  async function choose(name, value, role) {
    if (!value) return;
    const menu = labelled(name);
    if (!menu) return ui.line(name, false, 'not found, pick it by hand');
    const chosen = () => labelled(name)?.innerText.split('\n').some((t, i) => i && t.trim() === value);
    const entry = () => [...document.querySelectorAll(role === 'option' ? '[role="option"]' : '[role="dialog"] [role="button"]')]
      .find((o) => seen(o) && o.innerText.split('\n')[0].trim() === value);
    if (!chosen()) {
      if (!entry()) menu.click();
      (await waitFor(entry, 5000))?.click();
      await waitFor(chosen, 3000);
    }
    ui.line(name, !!chosen(), chosen() ? '' : `pick “${value}” by hand`);
  }
  async function description() {
    if (!field('Description')) {
      [...document.querySelectorAll('[role="button"][aria-expanded="false"]')].find((b) => /^More details/.test(b.innerText.trim()))?.click();
      await waitFor(() => field('Description'), 5000);
    }
    await fillText(ui, 'Description', field('Description'), item.edit.description);
  }
  // Facebook shows "$1,200" once 1200 is typed.
  const samePrice = (shown, want) => shown.trim() !== '' && Number(shown.replace(/[^\d.]/g, '')) === Number(want);
  const photoCount = () => {
    for (const s of document.querySelectorAll('span,div')) {
      if (s.childElementCount > 6 || s.textContent.length > 90) continue;
      const m = s.textContent.match(/^\s*Photos\D{0,8}(\d+)\s*\/\s*\d+/);
      if (m) return Number(m[1]);
    }
    return 0;
  };
  let busy = false;
  async function fill() {
    if (busy) return;
    busy = true;
    try {
      ui.say('Filling the form…');
      await fillText(ui, 'Title', field('Title'), item.edit.title.trim());
      await fillText(ui, 'Price', field('Price'), item.edit.priceType === 'GIVE_AWAY' ? '0' : String(item.edit.price), samePrice);
      await choose('Category', item.edit.categoryId, 'button');
      await choose('Condition', CONDITION[item.edit.condition], 'option');
      await description();
      await fillPhotos(ui, item, {
        input: () => [...document.querySelectorAll('input[type="file"]')].find((f) => /image/.test(f.accept) && f.multiple),
        shown: photoCount
      });
      ui.say('Check the location and details, then press Next and Publish yourself.');
    } finally { busy = false; }
  }

  // Watch for your click on Publish, so the queue knows to move on. ListHop never clicks it.
  let submitted = false;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[role="button"],button');
    if (!b || !/^(Publish|Post)$/.test((b.getAttribute('aria-label') || b.innerText).trim()) || b.getAttribute('aria-disabled') === 'true') return;
    submitted = true;
    call('setState', { state: 'submitted' }).catch(() => {});
  }, true);
  const watch = setInterval(() => {
    if (!ui.host.isConnected) return clearInterval(watch);
    if (CREATE.test(location.pathname)) return;
    clearInterval(watch);
    submitted && /^\/marketplace\/(you|item)/.test(location.pathname) ? ui.posted().catch((e) => ui.say(e.message)) : ask();
  }, 700);

  if (job.state !== 'filling') await call('setState', { state: 'filling' });
  ui.button('Fill again', fill);
  ui.button('Skip this one', () => ui.next(true));
  ui.button('Stop', ui.stop);
  ui.say('Waiting for Facebook’s form…');
  if (!await waitFor(() => field('Title'), 20000)) return ui.say('Facebook’s form did not open. ListHop needs Facebook set to English. Press Fill again once you can see the form.');
  await sleep(500);
  if (field('Title').value.trim()) ui.say('The form already has something in it, so ListHop left it alone. Press Fill again to replace it.');
  else await fill();
})();
