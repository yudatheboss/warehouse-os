import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import "./globals.css";
import { currentUser } from "@/lib/auth";
import { signOut } from "./actions";
import { NavLinks } from "./NavLinks";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Warehouse OS",
  description: "Stock, sales and settlements for every warehouse.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen font-sans antialiased">
        {process.env.WOS_LOCAL_COPY && (
          <p className="bg-yellow-300 px-4 py-1.5 text-center text-sm font-semibold text-black">
            Test copy on this computer. Nothing here touches the real data.
          </p>
        )}
        {user && (
          <header className="sticky top-0 z-20 border-b border-line/80 bg-white/80 backdrop-blur-md">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
              <Link href="/" className="flex items-center gap-2 text-base font-bold tracking-tight">
                Warehouse OS
              </Link>
              <div className="ml-auto flex items-center gap-2 text-sm sm:order-3">
                <span className="hidden text-muted sm:inline">{user.name}</span>
                <span className="text-muted sm:hidden">{user.name.split(" ")[0]}</span>
                <form action={signOut}>
                  <Button variant="outline" size="sm">
                    Sign out
                  </Button>
                </form>
              </div>
              <div className="w-full sm:order-2 sm:w-auto">
                <NavLinks admin={user.role === "admin"} />
              </div>
            </div>
          </header>
        )}
        <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
        {/* Pop-up notices (Sonner): "Saved.", "Delivery received." and the like, at the bottom where a thumb is. */}
        <Toaster
          position="bottom-center"
          toastOptions={{
            classNames: {
              toast: "!rounded-2xl !border-0 !bg-ink !text-white !shadow-lg !font-sans",
              icon: "!text-emerald-300",
            },
          }}
        />
      </body>
    </html>
  );
}
