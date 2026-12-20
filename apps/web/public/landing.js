(() => {
  const walkthrough =
    /steel-portal-staging|localhost|127\.0\.0\.1/i.test(location.hostname);

  const routes = {
    // Create workspace always uses /signup. On staging login-off, AccountGate
    // explains the shared walkthrough instead of dead-ending email signup.
    primary: '/signup',
    signin: '/app/#/signin',
    billing: walkthrough ? '/app/#/settings?section=billing' : '/billing',
    surfaces: {
      creator: '/app/',
      learn: '/app/#/learn',
      models: '/app/#/models',
      runner: '/app/#/runner',
      designer: '/app/#/designer',
      observability: '/app/#/observability',
      tokens: '/app/#/settings?section=tokens',
      ai: '/app/#/settings?section=ai',
      database: '/app/#/settings?section=database',
    },
  };

  document.querySelectorAll('[data-cta="primary"]').forEach((node) => {
    node.setAttribute('href', routes.primary);
  });
  document.querySelectorAll('[data-cta="signin"]').forEach((node) => {
    node.setAttribute('href', routes.signin);
  });
  document.querySelectorAll('[data-cta="billing"]').forEach((node) => {
    node.setAttribute('href', routes.billing);
  });
  document.querySelectorAll('[data-cta="surface"]').forEach((node) => {
    const surface = node.getAttribute('data-surface');
    const href = routes.surfaces[surface];
    if (!href) return;
    // Deep-link into the app surface; AccountGate enforces login in production.
    node.setAttribute('href', href);
  });

  const steps = [...document.querySelectorAll('.steps li')];
  if (!steps.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    steps[0]?.classList.add('is-active');
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          steps.forEach((step) => step.classList.toggle('is-active', step === entry.target));
        }
      });
    },
    { rootMargin: '-35% 0px -45% 0px', threshold: 0.2 },
  );
  steps.forEach((step) => observer.observe(step));
})();
