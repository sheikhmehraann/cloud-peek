import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { TopNav } from "@/components/layout/TopNav";
import { MobileDock } from "@/components/layout/MobileDock";
import { Footer } from "@/components/layout/Footer";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { APP_DESCRIPTION, APP_NAME, REPO_URL } from "@/lib/constants";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: `${APP_NAME} — browser cinema`,
    template: `%s · ${APP_NAME}`,
  },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  icons: { icon: "/icons/cloud-peek.svg" },
  openGraph: {
    title: `${APP_NAME} — browser cinema`,
    description: APP_DESCRIPTION,
    siteName: APP_NAME,
    type: "website",
    images: ["/icons/cloud-peek.svg"],
  },
  other: {
    "github-repository": REPO_URL,
  },
};

export const viewport: Viewport = {
  themeColor: "#080706",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <ToastProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink"
          >
            Skip to content
          </a>
          <TopNav />
          <main id="main-content" className="min-h-[70vh] pb-24 lg:pb-0">
            {children}
          </main>
          <Footer />
          <MobileDock />
        </ToastProvider>
      </body>
    </html>
  );
}
