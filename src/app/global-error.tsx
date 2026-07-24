"use client";

import { useEffect } from "react";

type GlobalErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("Unhandled client error", {
      name: error.name,
      message: error.message,
      stack: error.stack,
      digest: error.digest,
      pathname: typeof window !== "undefined" ? window.location.pathname : undefined,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
    });
  }, [error]);

  return (
    <html lang="en" dir="ltr">
      <body>
        <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10 text-foreground">
          <section className="w-full max-w-md rounded-md border border-border bg-card p-6 text-center shadow-soft">
            <p className="text-sm font-semibold text-primary">Anar</p>
            <h1 className="mt-3 text-2xl font-semibold">This page could not be loaded.</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Something went wrong while opening the app. Please try again.
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995]"
                onClick={reset}
                type="button"
              >
                Try again
              </button>
              <a
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted"
                href="/today"
              >
                Go to Today
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
