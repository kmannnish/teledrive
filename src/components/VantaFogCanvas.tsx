"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface VantaFogCanvasProps {
  darkMode: boolean;
}

export default function VantaFogCanvas({ darkMode }: VantaFogCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let effect: { destroy: () => void } | null = null;
    let cancelled = false;

    async function initFog() {
      try {
        (window as unknown as Record<string, unknown>).THREE = THREE;
        // @ts-expect-error vanta dist module has no TypeScript declarations
        const mod = await import("vanta/dist/vanta.fog.min");
        const winVanta = (
          window as unknown as {
            VANTA?: { FOG?: (opts: Record<string, unknown>) => { destroy: () => void } };
          }
        ).VANTA;
        const FOG = typeof mod.default === "function" ? mod.default : winVanta?.FOG;
        if (cancelled || !el || typeof FOG !== "function") return;

        effect = FOG({
          el,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          blurFactor: 0.65,
          speed: 1.4,
          zoom: 0.9,
          ...(darkMode
            ? {
                highlightColor: 0xff6b35,
                midtoneColor: 0xd946ef,
                lowlightColor: 0x3b0764,
                baseColor: 0x09051a,
              }
            : {
                highlightColor: 0xffc300,
                midtoneColor: 0xff3d00,
                lowlightColor: 0x6d28d9,
                baseColor: 0xffe4e6,
              }),
        });
      } catch (err) {
        console.error("Vanta Fog init error:", err);
      }
    }

    initFog();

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
