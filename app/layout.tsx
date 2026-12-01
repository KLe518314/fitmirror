import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FitMirror — Wear what you already own",
  description:
    "FitMirror is a wardrobe-first AI stylist for HackTheFashion Global'26: digitise your closet, plan complete outfits, and try them on yourself with the Clothsy AI try-on API.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
