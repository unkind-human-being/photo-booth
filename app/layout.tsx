import type { Metadata, Viewport } from "next";
import "@fontsource-variable/nunito";
import "@fontsource/pacifico";
import "./globals.css";

export const metadata: Metadata = {
  title: "Milina · Photo Booth",
  description: "A little photo booth for two. Share an eight-digit code, pose together, and take home a photo strip.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffebf2" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
