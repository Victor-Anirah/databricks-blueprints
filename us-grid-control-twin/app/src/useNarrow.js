import { useEffect, useState } from 'react';

/**
 * True below 1024px.
 *
 * The HUD was built for a 1920px canvas: the KPI rail is 272px and the What-If panel is
 * 268px, both position:fixed to opposite edges. On a 412px phone that is 556px of panel
 * in 412px of screen, so they stack on top of each other and both get clipped. Most of
 * the traffic to this app arrives from a LinkedIn Featured card, which is overwhelmingly
 * mobile, so that was the majority experience.
 *
 * Below this breakpoint the layout stops floating and becomes an ordinary scrolling page.
 */
export default function useNarrow(query = '(max-width: 1023px)') {
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setNarrow(e.matches);
    mq.addEventListener('change', onChange);
    setNarrow(mq.matches);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return narrow;
}
