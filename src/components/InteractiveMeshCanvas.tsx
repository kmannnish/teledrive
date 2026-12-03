"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface InteractiveMeshCanvasProps {
  darkMode: boolean;
}

export default function InteractiveMeshCanvas({ darkMode }: InteractiveMeshCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let effect: { destroy: () => void } | null = null;
    let cancelled = false;

    async function initVanta() {
      try {
        (window as unknown as Record<string, unknown>).THREE = THREE;
        // @ts-expect-error vanta dist module has no TypeScript declarations
        const mod = await import("vanta/dist/vanta.birds.min");
        const winVanta = (window as unknown as { VANTA?: { BIRDS?: (opts: Record<string, unknown>) => { destroy: () => void } } }).VANTA;
        const BIRDS = typeof mod.default === "function" ? mod.default : winVanta?.BIRDS;
        if (cancelled || !el || typeof BIRDS !== "function") return;

        effect = BIRDS({
          el,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          scale: 1.0,
          scaleMobile: 1.0,
          backgroundAlpha: 0.0,
          color1: 0x0088cc,
          color2: 0x38bdf8,
          colorMode: "lerpGradient",
          birdSize: 1.15,
          wingSpan: 26.0,
          speedLimit: 5.0,
          separation: 24.0,
          alignment: 22.0,
          cohesion: 24.0,
          quantity: 5.0,
        });
      } catch (err) {
        console.error("Vanta init error:", err);
      }
    }

    initVanta();

    return () => {
      cancelled = true;
      if (effect) {
        try {
          effect.destroy();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [darkMode]);

  return (
    <div
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{
        background: darkMode
          ? "radial-gradient(ellipse at 50% 44%, #0f2a8c 0%, #060f33 48%, #020512 100%)"
          : "radial-gradient(ellipse at 50% 44%, #dbeafe 0%, #eff6ff 52%, #f8fafc 100%)",
      }}
    >
      <div ref={containerRef} className="w-full h-full opacity-70" />
    </div>
  );
}
