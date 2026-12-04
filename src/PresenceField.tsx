import { useEffect, useRef } from "react";
// A procedural halftone presence: drawn from equations, with no stock imagery.
export default function PresenceField({
  active = false,
}: {
  active?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let frame = 0,
      id = 0;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const paint = () => {
      const w = el.clientWidth,
        h = el.clientHeight,
        dpr = Math.min(window.devicePixelRatio, 2);
      if (el.width !== w * dpr || el.height !== h * dpr) {
        el.width = w * dpr;
        el.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const time = reduced ? 0 : frame * 0.009;
      for (let row = 0; row < 48; row++)
        for (let col = 0; col < 51; col++) {
          const x = (col - 25) / 22,
            y = (row - 24) / 22;
          const head = (x * x) / 0.44 + ((y + 0.29) * (y + 0.29)) / 0.55 < 1;
          const body =
            Math.abs(x) < 0.66 &&
            y > -0.26 &&
            y < 0.65 + 0.08 * Math.cos(x * 13);
          if (!head && !body) continue;
          const eye =
            (Math.abs(x - 0.23) < 0.066 || Math.abs(x + 0.23) < 0.066) &&
            y > -0.36 &&
            y < -0.16;
          const wave = Math.sin(x * 8 + y * 7 + time) * 0.5 + 0.5;
          const ring = Math.sin(
            Math.sqrt(x * x + (y + 0.2) * (y + 0.2)) * 30 - time * 1.5,
          );
          const radius = eye ? 0.35 : 0.7 + wave * 0.75 + (ring > 0 ? 0.4 : 0);
          const px = w * 0.53 + x * w * 0.32 + Math.sin(y * 6 + time) * 3,
            py = h * 0.56 + y * h * 0.43;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle = eye
            ? "rgba(15,25,21,.8)"
            : `rgba(${active ? "201,242,144" : "178,211,157"},${0.27 + wave * 0.59})`;
          ctx.fill();
        }
      frame++;
      if (!reduced) id = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(id);
  }, [active]);
  return (
    <canvas
      ref={canvas}
      className="presence-canvas"
      aria-label="An abstract ghost made of a living field of halftone dots"
      role="img"
    />
  );
}
