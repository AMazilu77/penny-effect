"use client";
// EXPERIMENT (branch experiment/lorenz-background): a faint, animated Lorenz
// attractor behind the whole app, with pulses of "energy" running along it.
// Purely decorative: hidden from screen readers, ignores clicks, and stands
// still for people who ask their OS for reduced motion.
//
// It's a client component because it needs the browser's <canvas> and
// requestAnimationFrame. The math is in src/lib/lorenz.ts and the drawing
// in src/lib/lorenz-render.ts; tweak the look with LORENZ_BG there.
import { useEffect, useRef } from "react";
import { lorenzPoints } from "@/lib/lorenz";
import { createRenderState, drawLorenzFrame } from "@/lib/lorenz-render";

export function LorenzBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const color = getComputedStyle(document.documentElement).getPropertyValue("--lorenz") || "#1b6b3c";
    const state = createRenderState(lorenzPoints(), color);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let width = 0;
    let height = 0;
    let frame = 0;
    const startedAt = performance.now();
    // A fixed moment of the animation, shown when motion is reduced.
    const STILL_TIME = 12;

    const resize = () => {
      // Capped at 2x: sharper than that costs battery and nobody can tell.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reducedMotion.matches) drawLorenzFrame(ctx, state, width, height, STILL_TIME);
    };

    // requestAnimationFrame pauses on its own when the tab is hidden.
    const tick = (now: number) => {
      drawLorenzFrame(ctx, state, width, height, (now - startedAt) / 1000);
      frame = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      if (reducedMotion.matches) drawLorenzFrame(ctx, state, width, height, STILL_TIME);
      else frame = requestAnimationFrame(tick);
    };

    resize();
    start();
    window.addEventListener("resize", resize);
    reducedMotion.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      reducedMotion.removeEventListener("change", start);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
    />
  );
}
