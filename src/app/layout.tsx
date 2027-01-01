import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "@/components/pwa-register";
import { ToastProvider } from "@/components/toast";

// Typographie SIGNATURE — Plus Jakarta Sans (moderne, professionnelle, premium).
const signatureSans = Plus_Jakarta_Sans({
  variable: "--font-signature-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AUTO DYALI | Automotive Management",
  description:
    "AUTO DYALI — SaaS de gestion automobile complet pour garages : atelier, POS, stocks, caisse, employés et réservations. ACH GROUP.",
  applicationName: "AUTO DYALI",
  // Le jeton d'activation voyage dans le fragment : aucun Referer ne doit
  // pouvoir le divulguer, y compris vers un site tiers.
  referrer: "no-referrer",
  icons: {
    icon: ["/icons/auto-dyali-192.png", "/icons/auto-dyali-512.png"],
    apple: "/icons/auto-dyali-192.png",
  },
  appleWebApp: {
    capable: true,
    title: "AUTO DYALI",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#111514",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${signatureSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col"><PwaRegister /><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
