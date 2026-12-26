// Browsers run "Leave site?" checks in the order they were added, so this one has to be in place before the page's own.
// It does nothing until you have published or skipped the listing in this tab.
window.addEventListener('beforeunload', (e) => { if (globalThis.__lhLeaving) e.stopImmediatePropagation(); }, true);
