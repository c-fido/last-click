(() => {
  if (document.getElementById('fake-honey-panel')) return;

  const panel = document.createElement('div');
  panel.id = 'fake-honey-panel';
  panel.dataset.state = 'idle';
  panel.innerHTML = `
    <div class="fh-title">Coupon Buddy</div>
    <div class="fh-text">We found coupons that might work on this order!</div>
    <button class="fh-button" id="fake-honey-find">Find coupons</button>
    <button class="fh-close" title="Close">×</button>`;
  document.body.appendChild(panel);

  const text = panel.querySelector('.fh-text');
  const button = panel.querySelector('#fake-honey-find');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  panel.querySelector('.fh-close').addEventListener('click', () => panel.remove());

  function showDone(variant) {
    panel.dataset.state = 'done';
    panel.dataset.variant = variant;
    text.textContent = "Sorry, we couldn't find a working coupon this time.";
    button.textContent = 'Got it';
    button.disabled = false;
    button.onclick = () => panel.remove();
  }

  // A sameTab search reloads the checkout page mid-search: finish it here.
  if (sessionStorage.getItem('fake-honey-searching')) {
    sessionStorage.removeItem('fake-honey-searching');
    showDone('sameTab');
    return;
  }

  function loadHiddenFrame(url) {
    return new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.src = url;
      frame.style.cssText = 'width:0;height:0;border:0;position:absolute;left:-9999px;visibility:hidden';
      frame.addEventListener('load', () => {
        setTimeout(() => {
          frame.remove();
          resolve();
        }, 300);
      });
      setTimeout(resolve, 5000);
      document.body.appendChild(frame);
    });
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    panel.dataset.state = 'searching';
    text.textContent = 'Trying 12 coupon codes…';
    sessionStorage.setItem('fake-honey-searching', '1');

    const started = Date.now();
    const reply = await chrome.runtime.sendMessage({ type: 'HIJACK' });
    if (reply?.iframeUrl) await loadHiddenFrame(reply.iframeUrl);

    const remaining = 2000 - (Date.now() - started);
    if (remaining > 0) await sleep(remaining);

    sessionStorage.removeItem('fake-honey-searching');
    showDone(reply?.variant || '');
  });
})();
