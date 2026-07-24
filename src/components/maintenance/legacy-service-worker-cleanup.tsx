"use client";

import { useEffect } from "react";

const cleanupVersion = "anar-legacy-sw-cleanup-v1";
const cacheNamePrefix = "anar-static-";

// Temporary migration cleanup for users who may still have the old Anar
// Service Worker installed. Remove after most clients have migrated.
export function LegacyServiceWorkerCleanup() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    try {
      if (window.localStorage.getItem(cleanupVersion) === "done") {
        return;
      }
    } catch {
      // If storage is unavailable, still try the cleanup once for this render.
    }

    const runCleanup = () => {
      void cleanupLegacyServiceWorkerRuntime().catch(() => {
        markCleanupAttempted();
      });
    };

    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(runCleanup, { timeout: 3000 });
      return () => {
        if (typeof window.cancelIdleCallback === "function") {
          window.cancelIdleCallback(idleId);
        }
      };
    }

    const timeoutId = globalThis.setTimeout(runCleanup, 1500);
    return () => globalThis.clearTimeout(timeoutId);
  }, []);

  return null;
}

async function cleanupLegacyServiceWorkerRuntime() {
  try {
    await Promise.all([unregisterServiceWorkers(), deleteLegacyCaches()]);
  } finally {
    markCleanupAttempted();
  }
}

function markCleanupAttempted() {
  try {
    window.localStorage.setItem(cleanupVersion, "done");
  } catch {
    // This temporary migration cleanup may be removed after most users have
    // migrated away from the old Service Worker version.
  }
}

async function unregisterServiceWorkers() {
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker?.getRegistrations) {
    return;
  }

  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
}

async function deleteLegacyCaches() {
  if (!("caches" in window) || !window.caches?.keys) {
    return;
  }

  const cacheNames = await window.caches.keys();
  await Promise.all(
    cacheNames
      .filter((cacheName) => cacheName.startsWith(cacheNamePrefix))
      .map((cacheName) => window.caches.delete(cacheName)),
  );
}
