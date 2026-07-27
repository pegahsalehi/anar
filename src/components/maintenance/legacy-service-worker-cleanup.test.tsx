import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LegacyServiceWorkerCleanup } from "@/components/maintenance/legacy-service-worker-cleanup";

describe("LegacyServiceWorkerCleanup", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { reload: vi.fn() },
    });
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      value: (callback: IdleRequestCallback) => {
        queueMicrotask(() =>
          callback({
            didTimeout: false,
            timeRemaining: () => 50,
          }),
        );
        return 1;
      },
    });
    Object.defineProperty(window, "cancelIdleCallback", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("does not register a new service worker", () => {
    const register = vi.fn();
    installServiceWorkerMock({ register });

    render(<LegacyServiceWorkerCleanup />);

    expect(register).not.toHaveBeenCalled();
  });

  it("unregisters legacy workers and deletes old Anar caches once without reloading", async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    const cacheDelete = vi.fn().mockResolvedValue(true);

    installServiceWorkerMock({
      getRegistrations: vi.fn().mockResolvedValue([{ unregister }]),
    });
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: {
        delete: cacheDelete,
        keys: vi.fn().mockResolvedValue(["anar-static-old", "other-cache"]),
      },
    });

    render(<LegacyServiceWorkerCleanup />);

    await waitFor(() => {
      expect(unregister).toHaveBeenCalledTimes(1);
    });
    expect(cacheDelete).toHaveBeenCalledWith("anar-static-old");
    expect(cacheDelete).not.toHaveBeenCalledWith("other-cache");
    expect(window.localStorage.getItem("anar-legacy-sw-cleanup-v2")).toBe("done");
    expect(window.location.reload).not.toHaveBeenCalled();

    render(<LegacyServiceWorkerCleanup />);

    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it("handles rejected cleanup promises without crashing startup", async () => {
    installServiceWorkerMock({
      getRegistrations: vi.fn().mockRejectedValue(new Error("Service worker unavailable")),
    });
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: {
        delete: vi.fn(),
        keys: vi.fn().mockRejectedValue(new Error("Cache storage unavailable")),
      },
    });

    render(<LegacyServiceWorkerCleanup />);

    await waitFor(() => {
      expect(window.localStorage.getItem("anar-legacy-sw-cleanup-v2:attempts")).toBe("1");
    });
    expect(window.localStorage.getItem("anar-legacy-sw-cleanup-v2")).toBeNull();
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it("safely skips cleanup when browser APIs are unavailable", async () => {
    Object.defineProperty(window.navigator, "serviceWorker", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: undefined,
    });

    render(<LegacyServiceWorkerCleanup />);

    await waitFor(() => {
      expect(window.localStorage.getItem("anar-legacy-sw-cleanup-v2")).toBe("done");
    });
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it("reloads a controlled page once after unregistering a legacy worker", async () => {
    const unregister = vi.fn().mockResolvedValue(true);

    installServiceWorkerMock({
      controller: {},
      getRegistrations: vi.fn().mockResolvedValue([{ unregister }]),
    });

    render(<LegacyServiceWorkerCleanup />);

    await waitFor(() => {
      expect(window.localStorage.getItem("anar-legacy-sw-cleanup-v2")).toBe("done");
    });
    expect(window.location.reload).toHaveBeenCalledTimes(1);
  });

  it("does not require cancelIdleCallback when idle scheduling exists", async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    installServiceWorkerMock({
      getRegistrations: vi.fn().mockResolvedValue([{ unregister }]),
    });
    Object.defineProperty(window, "cancelIdleCallback", {
      configurable: true,
      value: undefined,
    });

    const { unmount } = render(<LegacyServiceWorkerCleanup />);

    expect(() => unmount()).not.toThrow();
    await waitFor(() => {
      expect(unregister).toHaveBeenCalledTimes(1);
    });
  });
});

function installServiceWorkerMock(serviceWorker: Record<string, unknown>) {
  Object.defineProperty(window.navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistrations: vi.fn().mockResolvedValue([]),
      ...serviceWorker,
    },
  });
}
