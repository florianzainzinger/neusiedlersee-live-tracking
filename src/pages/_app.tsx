import "@/styles/globals.css";
import "leaflet/dist/leaflet.css";

import type { AppProps } from "next/app";
import { useTheme } from "../hooks/useTheme";
import { useEffect, useState } from "react";
import { logFirestorePaths } from "../lib/envBasePath";

export default function App({ Component, pageProps }: AppProps) {
  useTheme(); // Initializes global dynamic time-of-day theming on the <body> class

  const [perfMode, setPerfMode] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    logFirestorePaths();

    // Optional: automatically enable if prefers-reduced-motion
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) {
      document.body.classList.add("perf-no-blur");
      setPerfMode(true);
      console.log("Performance debug mode enabled (prefers-reduced-motion)");
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl + Shift + P
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        const isEnabled = document.body.classList.toggle("perf-no-blur");
        setPerfMode(isEnabled);
        console.log(`Performance debug mode ${isEnabled ? 'ON' : 'OFF'}`);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      {perfMode && (
        <div style={{
          position: 'fixed',
          top: '8px',
          right: '8px',
          zIndex: 99999,
          background: 'rgba(255, 0, 0, 0.9)',
          color: 'white',
          fontSize: '10px',
          fontWeight: 'bold',
          padding: '4px 8px',
          borderRadius: '4px',
          pointerEvents: 'none',
          fontFamily: 'monospace, sans-serif'
        }}>
          PERF MODE: ON
        </div>
      )}
      <Component {...pageProps} />
    </>
  );
}