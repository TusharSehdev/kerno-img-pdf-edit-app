import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Kerno — Precision PDF & Image Text Studio",
  description:
    "Edit text directly inside PDF documents and raster images with automatic font matching, harmonic inpainting, and 100% client-side zero-persistence privacy.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-touch-icon.svg", type: "image/svg+xml" }],
  },
  openGraph: {
    title: "Kerno — Precision PDF & Image Text Studio",
    description:
      "100% client-side PDF & raster image text editor with automatic font/style matching and zero-persistence privacy.",
    type: "website",
    siteName: "Kerno",
  },
  twitter: {
    card: "summary",
    title: "Kerno — Precision PDF & Image Text Studio",
    description:
      "100% client-side PDF & raster image text editor with automatic font/style matching.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="bg-[#ECECE9] text-[#18181B] antialiased selection:bg-[#2563EB]/15 selection:text-[#18181B]">
        {children}
      </body>
    </html>
  );
}
