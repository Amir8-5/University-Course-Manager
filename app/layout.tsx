import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ClerkProvider } from "@clerk/nextjs";
import { Providers } from "@/components/Providers";
import { SiteHeader } from "@/components/SiteHeader";
import { GuestBanner } from "@/components/GuestBanner";
import { MoveGuestCourses } from "@/components/MoveGuestCourses";
import { isGuest } from "@/lib/guest";
import { THEME_STORAGE_KEY } from "@/lib/constants";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Course Manager",
  description: "Manage university courses, grades, and GPA",
};

const themeScript = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var t=localStorage.getItem(k);var d=document.documentElement;if(t==="dark"){d.classList.add("dark");d.classList.remove("light");}else if(t==="light"){d.classList.add("light");d.classList.remove("dark");}else{d.classList.remove("light","dark");}}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const guest = await isGuest();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <ClerkProvider>
        <body className="min-h-full flex flex-col bg-background font-sans antialiased">
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          <Providers guest={guest}>
            <SiteHeader />
            <GuestBanner />
            <MoveGuestCourses />
            {children}
          </Providers>
          <Analytics />
          <SpeedInsights />
        </body>
      </ClerkProvider>
    </html>
  );
}
