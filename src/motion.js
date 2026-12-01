const Motion = (() => {
  const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--duration-instant'));

  function animateNumber({ from, to, render, onFinish }) {
    if (reduced() || Math.abs(from - to) < 0.5) {
      render(to);
      onFinish?.();
      return { cancel() {} };
    }
    const start = performance.now(), time = duration();
    let frame = requestAnimationFrame(step);
    function step(now) {
      const progress = reduced() ? 1 : Math.max(0, Math.min(1, (now - start) / time));
      render(to + (from - to) * (1 - progress) ** 3);
      if (progress < 1) frame = requestAnimationFrame(step);
      else onFinish?.();
    }
    return { cancel() { cancelAnimationFrame(frame); } };
  }

  function revealFromTrigger(element, trigger) {
    if (reduced() || !element) return null;
    const bounds = element.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const now = performance.now(), time = duration();
    if (element._revealAt && now - element._revealAt < time) return null;
    element._revealAt = now;

    const source = trigger?.getBoundingClientRect?.() || trigger;
    const x = source ? source.left + source.width / 2 - bounds.left : bounds.width / 2;
    const y = source ? source.top + source.height / 2 - bounds.top : Math.min(24, bounds.height * 0.18);
    const origin = `${Math.max(0, Math.min(bounds.width, x))}px ${Math.max(0, Math.min(bounds.height, y))}px`;
    const easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim();

    for (const animation of element.getAnimations()) animation.cancel();
    return element.animate([
      { transformOrigin: origin, transform: 'scale(0.985)', opacity: 0.88 },
      { transformOrigin: origin, transform: 'none', opacity: 1 }
    ], { duration: time, easing });
  }

  return { reduced, animateNumber, revealFromTrigger };
})();
