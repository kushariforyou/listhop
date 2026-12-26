// Fills Kijiji's post-ad form. Only acts in the tab ListHop opened for it.
(async () => {
  const { call, sleep, waitFor, panel, setValue, fillText, fillPhotos } = __lh;
  const q = (s) => document.querySelector(s);
  const job = await call('job', { site: 'kijiji' }).catch(() => null);
  if (!job) return;
  const { item } = job;
  const ui = panel(job);
  const onForm = await waitFor(() => q('#postad-title'), /p-post-ad/.test(location.pathname) ? 15000 : 500);

  if (!onForm) {
    const between = /p-select-category|login|register/i.test(location.pathname);
    if (!between && ['submitted', 'posted'].includes(job.state)) return ui.posted();
    ui.say(between ? 'Finish this step and ListHop will carry on when the ad form opens.' : 'This tab is waiting to fill an ad.');
    ui.button('Reopen the form', () => { location.href = `/p-post-ad.html?categoryId=${item.edit.categoryId}`; }, true);
    ui.button('Stop', ui.stop);
    return;
  }

  function condition() {
    const want = item.edit.condition, sel = q('#condition_s');
    if (!want || !sel) return;
    const ok = [...sel.options].some((o) => o.value === want);
    if (ok) setValue(sel, want);
    ui.line('Condition', ok, ok ? '' : 'pick it by hand');
  }
  async function price() {
    const radio = q(`input[name="postAdForm.priceType"][value="${item.edit.priceType}"]`);
    if (!radio) return ui.line('Price', !q('#PriceAmount'), 'this category has no such price option');
    if (!radio.checked) radio.click();
    if (item.edit.priceType === 'FIXED') return fillText(ui, 'Price', q('#PriceAmount'), String(item.edit.price));
    ui.line('Price', radio.checked);
  }
  let busy = false;
  async function fill() {
    if (busy) return;
    busy = true;
    try {
      ui.say('Filling the form…');
      await fillText(ui, 'Title', q('#postad-title'), item.edit.title.trim().slice(0, 64));
      await fillText(ui, 'Description', q('#pstad-descrptn'), item.edit.description);
      condition();
      await price();
      await fillPhotos(ui, item, {
        input: () => q('#MediaImageUpload input[type="file"]') || q('input[type="file"][accept*="image"]'),
        shown: () => document.querySelectorAll('#MediaUploadedImages > li:not(.pic-placeholder)').length
      });
      ui.say('Check the location and details, then click Kijiji’s “Post Your Ad” button yourself.');
    } finally { busy = false; }
  }

  // Watch for your click on Post, so the queue knows to move on. ListHop never clicks it.
  const form = q('#postad-title').form;
  const submitted = () => { call('setState', { state: 'submitted' }).catch(() => {}); };
  form?.addEventListener('submit', submitted, true);
  form?.addEventListener('click', (e) => { if (e.target.closest?.('button[type="submit"]')) submitted(); }, true);
  if (job.state !== 'filling') await call('setState', { state: 'filling' });

  ui.button('Fill again', fill);
  ui.button('Skip this one', () => ui.next(true));
  ui.button('Stop', ui.stop);
  if (q('#postad-title').value.trim()) {
    ui.say('Kijiji kept what was already in the form, so ListHop left it alone. Check for error messages above.');
  } else {
    if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
    await sleep(100);
    await fill();
  }
})();
