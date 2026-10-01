import type { Metadata } from "next";
import Link from "next/link";
import { Archivo } from "next/font/google";
import "./globals.css";
import { currentUser } from "@/lib/auth";
import { signOut } from "./actions";

const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo" });

export const metadata: Metadata = {
  title: "Warehouse OS",
  description: "Stock, sales and settlements for every warehouse.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <html lang="en" className={archivo.variable}>
      <body className="min-h-screen font-sans antialiased">
        {process.env.WOS_LOCAL_COPY && (
          <p className="bg-yellow-300 px-4 py-1.5 text-center text-sm font-semibold text-black">
            Test copy on this computer. Nothing here touches the real data.
          </p>
        )}
        {user && (
          <header className="sticky top-0 z-10 border-b border-line bg-white">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
              <Link href="/" className="text-lg font-extrabold tracking-tight">
                Warehouse OS
              </Link>
              <div className="ml-auto flex items-center gap-3 text-sm sm:order-3">
                <span className="text-muted">
                  {user.name} · {user.company}
                </span>
                <form action={signOut}>
                  <button className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-ground">
                    Sign out
                  </button>
                </form>
              </div>
              <nav className="-mx-3 flex w-full flex-wrap gap-0.5 text-sm font-semibold sm:order-2 sm:mx-0 sm:w-auto">
                <Link href="/" className="rounded-md px-3 py-2 hover:bg-ground">
                  Warehouses
                </Link>
                <Link href="/products" className="rounded-md px-3 py-2 hover:bg-ground">
                  Products
                </Link>
                <Link href="/sales" className="rounded-md px-3 py-2 hover:bg-ground">
                  Sales
                </Link>
                <Link href="/balance" className="rounded-md px-3 py-2 hover:bg-ground">
                  Balance
                </Link>
                {user.role === "admin" && (
                  <Link href="/people" className="rounded-md px-3 py-2 hover:bg-ground">
                    People
                  </Link>
                )}
              </nav>
            </div>
          </header>
        )}
        <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
