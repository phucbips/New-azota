import React from 'react';

const CHUNK_RETRY_STORAGE_KEY = 'azota_lazy_chunk_reload_ts';

function isChunkLoadFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Unable to preload CSS') ||
    msg.includes('Loading chunk')
  );
}

/**
 * Resilient React.lazy wrapper that retries transient mobile network hiccups once
 * and performs at most one controlled page reload per 15s window when a new deployment
 * invalidates old chunk hashes on iOS Safari or in-app WebViews (Zalo, Messenger).
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      // Short retry for transient 4G / cellular packet drops
      try {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return await importer();
      } catch (secondError) {
        if (typeof window !== 'undefined' && isChunkLoadFailure(secondError)) {
          try {
            const lastReload = Number(sessionStorage.getItem(CHUNK_RETRY_STORAGE_KEY) || '0');
            const now = Date.now();
            if (now - lastReload > 15000) {
              sessionStorage.setItem(CHUNK_RETRY_STORAGE_KEY, String(now));
              window.location.reload();
              return await new Promise<{ default: T }>(() => {});
            }
          } catch {
            // Ignore storage restrictions in iOS Private Browsing
          }
        }
        throw secondError ?? firstError;
      }
    }
  });
}
