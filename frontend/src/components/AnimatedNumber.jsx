import React, { useEffect, useRef, useState } from 'react';

export default function AnimatedNumber({ value = 0, duration = 480, suffix = '' }) {
  const num = Number(value) || 0;
  const [display, setDisplay] = useState(num);
  const prevRef = useRef(num);

  useEffect(() => {
    const start = prevRef.current;
    const diff = num - start;
    if (diff === 0) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(start + diff * eased));
      if (p < 1) raf = requestAnimationFrame(step);
      else prevRef.current = num;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [num, duration]);

  return <>{display}{suffix}</>;
}
