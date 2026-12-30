import { useEffect, useState } from 'react';
import type { ChartInterval, Filter } from './analyticsApi';

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const responseCache = new Map<string, { expiresAt: number; data: unknown }>();
const inflightRequests = new Map<string, Promise<unknown>>();

export function clearAnalyticsRequestCache() {
  responseCache.clear();
  inflightRequests.clear();
}

/**
 * Deduplicates concurrent identical requests and caches responses briefly
 * to avoid redundant fetches across widgets and filter switches.
 */
export async function cachedAnalyticsRequest<T>(
  cacheKey: string,
  loader: () => Promise<T>,
  ttlMs = 15000,
): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data as T;
  }

  const inflight = inflightRequests.get(cacheKey);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = loader()
    .then(data => {
      responseCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, data });
      return data;
    })
    .finally(() => {
      inflightRequests.delete(cacheKey);
    });

  inflightRequests.set(cacheKey, promise);
  return promise;
}

export type AnalyticsWidgetId =
  | 'breakdown'
  | 'heatmap'
  | 'comparison'
  | 'peakInsights'
  | 'recommendations';

export type AnalyticsPreferences = {
  visibleWidgets: Record<AnalyticsWidgetId, boolean>;
  compactMode: boolean;
  defaultInterval: ChartInterval;
  defaultUtility: Filter;
};

export const defaultAnalyticsPreferences: AnalyticsPreferences = {
  visibleWidgets: {
    breakdown: true,
    heatmap: true,
    comparison: true,
    peakInsights: true,
    recommendations: true,
  },
  compactMode: false,
  defaultInterval: 'daily',
  defaultUtility: 'all',
};

export function analyticsPreferencesKey(userKey?: string) {
  const scope = userKey?.trim().toLowerCase() || 'default';
  return `billwise-analytics-prefs:${scope}`;
}

export function loadAnalyticsPreferences(userKey?: string): AnalyticsPreferences {
  try {
    const raw = typeof localStorage !== 'undefined'
      ? localStorage.getItem(analyticsPreferencesKey(userKey))
      : null;
    if (!raw) return { ...defaultAnalyticsPreferences, visibleWidgets: { ...defaultAnalyticsPreferences.visibleWidgets } };
    const parsed = JSON.parse(raw) as Partial<AnalyticsPreferences>;
    return {
      visibleWidgets: {
        breakdown: parsed.visibleWidgets?.breakdown ?? true,
        heatmap: parsed.visibleWidgets?.heatmap ?? true,
        comparison: parsed.visibleWidgets?.comparison ?? true,
        peakInsights: parsed.visibleWidgets?.peakInsights ?? true,
        recommendations: parsed.visibleWidgets?.recommendations ?? true,
      },
      compactMode: typeof parsed.compactMode === 'boolean' ? parsed.compactMode : false,
      defaultInterval:
        parsed.defaultInterval === 'daily' || parsed.defaultInterval === 'weekly' || parsed.defaultInterval === 'monthly'
          ? parsed.defaultInterval
          : 'daily',
      defaultUtility:
        parsed.defaultUtility === 'all' || parsed.defaultUtility === 'electricity' ||
        parsed.defaultUtility === 'water' || parsed.defaultUtility === 'gas'
          ? parsed.defaultUtility
          : 'all',
    };
  } catch {
    return { ...defaultAnalyticsPreferences, visibleWidgets: { ...defaultAnalyticsPreferences.visibleWidgets } };
  }
}

export function saveAnalyticsPreferences(
  prefs: AnalyticsPreferences,
  userKey?: string,
): AnalyticsPreferences {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(analyticsPreferencesKey(userKey), JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
  return prefs;
}
