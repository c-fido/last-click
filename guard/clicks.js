function report(event) {
  if (!event.isTrusted) return;
  const anchor = event.composedPath().find((n) => n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement);
  if (!anchor || !/^https?:/.test(anchor.href)) return;
  chrome.runtime.sendMessage({ type: 'userClick', href: anchor.href, page: location.href, t: Date.now() }).catch(() => {});
}

for (const type of ['click', 'auxclick', 'contextmenu']) {
  window.addEventListener(type, report, { capture: true, passive: true });
}
