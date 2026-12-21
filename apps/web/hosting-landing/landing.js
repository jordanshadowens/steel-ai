(() => {
  // The login-off staging portal is a shared walkthrough. Send acquisition
  // links to the existing authenticated staging portal, while other hosts use
  // their own account entry points.
  const walkthroughHost = 'steel-portal-staging-yl3vqnwyta-uc.a.run.app';
  const accountHost = 'steel-web-staging-yl3vqnwyta-uc.a.run.app';
  const isHost = (host) => location.hostname === host || location.hostname.endsWith('---' + host);
  if (isHost(walkthroughHost)) {
    const accountOrigin = 'https://' + accountHost;
    document.querySelectorAll('a[href="/signup"], a[href="/app/#/signin"]').forEach((link) => {
      link.href = accountOrigin + link.getAttribute('href');
    });
  }

  if (isHost(walkthroughHost) || isHost(accountHost)) {
    const docsRoot = 'https://github.com/jordanshadowens/steel-ai/blob/main/docs/';
    document.querySelectorAll('a[href^="' + docsRoot + '"]').forEach((link) => {
      link.href = link.href.replace('/blob/main/docs/', '/blob/release/tim-production-review/docs/');
    });
  }

  const demo = document.getElementById('product-demo');
  if (!demo) return;

  const controls = demo.querySelector('[data-demo-controls]');
  const buttons = [...demo.querySelectorAll('[data-demo-select]')];
  const panels = [...demo.querySelectorAll('[data-demo-panel]')];
  if (!controls || buttons.length !== 2 || panels.length !== 2) return;

  function chooseRun(state) {
    buttons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.demoSelect === state));
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.demoPanel !== state;
    });
  }

  buttons.forEach((button) => {
    button.addEventListener('click', () => chooseRun(button.dataset.demoSelect));
  });
  controls.hidden = false;
})();
