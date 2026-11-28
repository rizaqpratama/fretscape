import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fretscape — 3D Guitar Practice Studio",
  description:
    "Turn guitar tablature into a synchronized 3D fretboard, audio playback and focused practice loops. Runs entirely in your browser.",
};

export const viewport: Viewport = {
  themeColor: "#121315",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
