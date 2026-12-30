import type { ReactNode } from "react";
import { Bricolage_Grotesque, Inter } from "next/font/google";

import "./conheca.css";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-cn-display",
  display: "swap",
});

const text = Inter({
  subsets: ["latin"],
  variable: "--font-cn-text",
  display: "swap",
});

export default function ConhecaLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return <div className={`conheca ${display.variable} ${text.variable}`}>{children}</div>;
}
