{
  const TYPES = ['click', 'auxclick', 'contextmenu'];
  const OPTIONS = { capture: true, passive: true };

  const stop = () => {
    for (const type of TYPES) window.removeEventListener(type, report, OPTIONS);
  };

  const topPage = () => {
    const ancestors = location.ancestorOrigins;
    return ancestors.length ? ancestors[ancestors.length - 1] : location.href;
  };

  const report = (event) => {
    if (!chrome.runtime?.id) {
      stop();
      return;
    }
    if (!event.isTrusted) return;
    const anchor = event.composedPath().find((n) => n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement);
    if (!anchor || !/^https?:/.test(anchor.href)) return;

    const t = Date.now();
    const click = { id: `${t}-${Math.random()}`, href: anchor.href, page: topPage(), t };
    try {
      chrome.storage.session.set({ lastClick: click }).catch(() => {});
      chrome.runtime.sendMessage({ type: 'userClick', ...click }).catch(() => {});
    } catch {
      stop();
    }
  };

  globalThis.affiliateGuardStop?.();
  globalThis.affiliateGuardStop = stop;
  for (const type of TYPES) window.addEventListener(type, report, OPTIONS);
}
