import "@/styles/globals.css";
import "leaflet/dist/leaflet.css";

import type { AppProps } from "next/app";
import { useTheme } from "../hooks/useTheme";

export default function App({ Component, pageProps }: AppProps) {
  useTheme(); // Initializes global dynamic time-of-day theming on the <body> class
  return <Component {...pageProps} />;
}