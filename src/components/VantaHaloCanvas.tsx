"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface VantaHaloCanvasProps {
  darkMode: boolean;
}

export default function VantaHaloCanvas({ darkMode }: VantaHaloCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let effect: { destroy: () => void } | null = null;
    let cancelled = false;

    async function initMinimalNet() {
      try {
        (window as unknown as Record<string, unknown>).THREE = THREE;
        // @ts-expect-error vanta dist module has no TypeScript declarations
        const mod = await import("vanta/dist/vanta.net.min");
        const winVanta = (
          window as unknown as {
            VANTA?: { NET?: (opts: Record<string, unknown>) => { destroy: () => void } };
          }
        ).VANTA;
        const NET = typeof mod.default === "function" ? mod.default : winVanta?.NET;
        if (cancelled || !el || typeof NET !== "function") return;

        effect = NET({
          el,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          scale: 1.0,
          scaleMobile: 1.0,
          points: 8.0,
          maxDistance: 20.0,
          spacing: 19.0,
          showDots: true,
          backgroundAlpha: 0.0,
          color: darkMode ? 0x38bdf8 : 0x60a5fa,
        });
      } catch (err) {
        console.error("Vanta Net init error:", err);
      }
    }

    initMinimalNet();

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
          ? "linear-gradient(180deg, #04091b 0%, #070f28 50%, #020512 100%)"
          : "linear-gradient(180deg, #0f172a 0%, #1e293b 100%)",
      }}
    >
      <div ref={containerRef} className="w-full h-full opacity-45" />
    </div>
  );
}
