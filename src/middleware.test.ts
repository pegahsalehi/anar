// @vitest-environment node

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({
  getSupabasePublicEnv: () => ({
    anonKey: "anon-key",
    url: "https://anar.supabase.co",
  }),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: getUserMock,
    },
  }),
}));

describe("middleware", () => {
  beforeEach(() => {
    getUserMock.mockReset();
  });

  it("keeps public and static assets out of the middleware matcher", async () => {
    const { config } = await import("@/middleware");

    expect(config.matcher).toEqual([
      "/today/:path*",
      "/foods/:path*",
      "/history/:path*",
      "/profile/:path*",
      "/settings/:path*",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
    ]);
    expect(config.matcher).not.toContain("/_next/static/:path*");
    expect(config.matcher).not.toContain("/_next/image/:path*");
    expect(config.matcher).not.toContain("/sw.js");
    expect(config.matcher).not.toContain("/manifest.webmanifest");
    expect(config.matcher).not.toContain("/offline.html");
  });

  it("redirects signed-out protected routes to login", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    const { middleware } = await import("@/middleware");

    const response = await middleware(new NextRequest("https://anar.test/today"));

    expect(getUserMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://anar.test/login?next=%2Ftoday");
  });

  it("redirects signed-in auth pages to today", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    const { middleware } = await import("@/middleware");

    const response = await middleware(new NextRequest("https://anar.test/login"));

    expect(getUserMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://anar.test/today");
  });
});
