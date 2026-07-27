"use client";

import { useEffect } from "react";

const cleanupVersion = "anar-legacy-sw-cleanup-v2";
const cleanupAttemptKey = `${cleanupVersion}:attempts`;
const cacheNamePrefix = "anar-static-";
const maxCleanupAttempts = 5;

// Temporary migration cleanup for users who may still have the old Anar
// Service Worker installed. Remove after most clients have migrated.
export function LegacyServiceWorkerCleanup() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    try {
      if (window.localStorage.getItem(cleanupVersion) === "done" || getCleanupAttempts() >= maxCleanupAttempts) {
        return;
      }
    } catch {
      // If storage is unavailable, still try the cleanup once for this render.
    }

    const runCleanup = () => {
      void cleanupLegacyServiceWorkerRuntime().catch(() => {
        markCleanupFailed();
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
  const wasControlled = Boolean(navigator.serviceWorker?.controller);
  const [unregisteredCount] = await Promise.all([
    unregisterServiceWorkers(),
    deleteLegacyCaches(),
  ]);

  markCleanupDone();

  if (wasControlled && unregisteredCount > 0) {
    window.location.reload();
  }
}

function markCleanupDone() {
  try {
    window.localStorage.setItem(cleanupVersion, "done");
    window.localStorage.removeItem(cleanupAttemptKey);
  } catch {
    // This temporary migration cleanup may be removed after most users have
    // migrated away from the old Service Worker version.
  }
}

function markCleanupFailed() {
  try {
    window.localStorage.setItem(cleanupAttemptKey, String(getCleanupAttempts() + 1));
  } catch {
    // If storage is unavailable, the cleanup will be retried on a future render.
  }
}

function getCleanupAttempts() {
  try {
    return Number(window.localStorage.getItem(cleanupAttemptKey) ?? "0") || 0;
  } catch {
    return 0;
  }
}

async function unregisterServiceWorkers() {
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker?.getRegistrations) {
    return 0;
  }

  const registrations = await navigator.serviceWorker.getRegistrations();
  const results = await Promise.all(registrations.map((registration) => registration.unregister()));

  return results.filter(Boolean).length;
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
