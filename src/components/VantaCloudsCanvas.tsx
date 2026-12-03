"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface VantaCloudsCanvasProps {
  darkMode: boolean;
}

export default function VantaCloudsCanvas({ darkMode }: VantaCloudsCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let effect: { destroy: () => void } | null = null;
    let cancelled = false;

    async function initClouds() {
      try {
        (window as unknown as Record<string, unknown>).THREE = THREE;
        // @ts-expect-error vanta dist module has no TypeScript declarations
        const mod = await import("vanta/dist/vanta.clouds.min");
        const winVanta = (
          window as unknown as {
            VANTA?: { CLOUDS?: (opts: Record<string, unknown>) => { destroy: () => void } };
          }
        ).VANTA;
        const CLOUDS = typeof mod.default === "function" ? mod.default : winVanta?.CLOUDS;
        if (cancelled || !el || typeof CLOUDS !== "function") return;

        effect = CLOUDS({
          el,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          speed: 1.1,
          ...(darkMode
            ? {
                backgroundColor: 0x0f172a,
                skyColor: 0x3b82b6,
                cloudColor: 0xe2e8f0,
                cloudShadowColor: 0x334e70,
                sunColor: 0xffb347,
                sunGlareColor: 0xff8c42,
                sunlightColor: 0xffd28a,
              }
            : {
                backgroundColor: 0xf8fafc,
                skyColor: 0x68b8d7,
                cloudColor: 0xffffff,
                cloudShadowColor: 0x4b6a8e,
                sunColor: 0xff9919,
                sunGlareColor: 0xff6633,
                sunlightColor: 0xff9933,
              }),
        });
      } catch (err) {
        console.error("Vanta Clouds init error:", err);
      }
    }

    initClouds();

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
    <div className="absolute inset-0 w-full h-full pointer-events-none">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
