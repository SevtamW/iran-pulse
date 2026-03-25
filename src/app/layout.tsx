import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Iran Pulse",
  description:
    "Current Iran situation overview with risk signals, key developments, and linked source coverage."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
