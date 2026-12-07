(() => {
  'use strict';
  for (const group of document.querySelectorAll('[data-kg-carousel]')) {
    const track = group.querySelector('.kg-carousel-track');
    const tools = group.querySelector('.kg-carousel-tools');
    const prev = group.querySelector('[data-prev]');
    const next = group.querySelector('[data-next]');
    if (!track || !tools || !prev || !next || !track.firstElementChild) continue;
    const update = () => {
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    };
    const move = (direction) => {
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      const distance = track.firstElementChild.getBoundingClientRect().width + gap;
      track.scrollBy({left: distance * direction, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    };
    prev.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    track.addEventListener('scroll', update, {passive:true});
    window.addEventListener('resize', update);
    tools.hidden = false;
    update();
  }
})();
