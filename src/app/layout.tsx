import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Swiggy for Clubs (prototype)",
  description: "Plan and order club event food within budget.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b4a24",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${jakarta.variable} font-sans antialiased`}>
        {/* Phone frame on wide screens, full screen on phones */}
        <div className="min-h-dvh sm:flex sm:items-center sm:justify-center sm:py-6">
          <div
            id="phone"
            className="relative mx-auto flex h-dvh w-full flex-col overflow-hidden bg-white sm:h-[844px] sm:w-[390px] sm:rounded-[44px] sm:border-[10px] sm:border-black sm:shadow-2xl"
          >
            {children}
          </div>
        </div>
      </body>
    </html>
  );
}
