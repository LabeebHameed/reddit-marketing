import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { Nav } from "@/components/nav";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Reddit Autopilot",
  description: "Find Reddit threads asking for your product, reply helpfully, track results.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-full antialiased">
        <div className="flex min-h-screen">
          <aside className="w-56 shrink-0 border-r bg-card/50">
            <div className="flex items-center gap-2 px-5 py-5">
              <div className="h-7 w-7 rounded-full bg-orange-600 text-center text-lg font-bold leading-7 text-white">
                r/
              </div>
              <span className="text-sm font-semibold tracking-tight">Reddit Autopilot</span>
            </div>
            <Nav />
          </aside>
          <main className="min-w-0 flex-1 p-8">{children}</main>
        </div>
        <Toaster richColors />
      </body>
    </html>
  );
}
