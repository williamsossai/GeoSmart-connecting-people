import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import {
  refreshPendingSyncCount,
  subscribeOfflineSync,
  syncAllPendingChanges,
  type OfflineSyncState,
} from '../lib/offline-sync.ts';

export const ConnectivityBanner: React.FC = () => {
  const { currentUser, idToken, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [syncState, setSyncState] = useState<OfflineSyncState>({
    pendingCount: 0,
    syncing: false,
    lastSyncedAt: null,
    lastSyncedCount: 0,
    lastError: null,
  });
  const [justSyncedCount, setJustSyncedCount] = useState<number | null>(null);

  const getToken = useCallback(async () => {
    const token = (await currentUser?.getIdToken?.()) || idToken;
    if (!token) throw new Error('Sign in required to sync.');
    return token;
  }, [currentUser, idToken]);

  const runSync = useCallback(async () => {
    if (!currentUser?.uid || !navigator.onLine) return;
    const res = await syncAllPendingChanges(currentUser.uid, getToken);
    if (res.synced > 0) {
      await refreshOverview().catch(() => undefined);
      setJustSyncedCount(res.synced);
      window.setTimeout(() => {
        setJustSyncedCount((prev) => (prev === res.synced ? null : prev));
      }, 4500);
    }
  }, [currentUser?.uid, getToken, refreshOverview]);

  useEffect(() => {
    return subscribeOfflineSync(setSyncState);
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      void runSync();
    };
    const handleOffline = () => {
      setOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runSync]);

  // Check queued items when user signs in and auto-sync immediately if online
  useEffect(() => {
    if (!currentUser?.uid) {
      void refreshPendingSyncCount(null);
      return;
    }
    let cancelled = false;
    void refreshPendingSyncCount(currentUser.uid).then((count) => {
      if (!cancelled && count > 0 && navigator.onLine) {
        void runSync();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, runSync]);

  if (!online) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950"
      >
        <div className="mx-auto flex max-w-7xl items-start gap-2.5 text-xs sm:items-center sm:text-sm">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-semibold">{t('connectivity.offlineTitle')}</span>{' '}
            {t('connectivity.offlineDesc')}
            {syncState.pendingCount > 0 && (
              <span className="ml-1.5 font-semibold tabular-nums">
                {t('connectivity.offlineQueuedCount', { count: syncState.pendingCount })}
              </span>
            )}
          </p>
        </div>
      </div>
    );
  }

  if (syncState.syncing || syncState.pendingCount > 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-[#05224C]"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw
              className={`h-4 w-4 shrink-0 text-sky-700 ${syncState.syncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="font-medium truncate tabular-nums">
              {syncState.syncing
                ? t('connectivity.syncing', { count: syncState.pendingCount })
                : t('connectivity.pendingOnline', { count: syncState.pendingCount })}
            </span>
          </div>
          {!syncState.syncing && currentUser?.uid && (
            <button
              type="button"
              onClick={() => void runSync()}
              className="min-h-9 px-3 py-1 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition"
            >
              {t('connectivity.syncNow')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (justSyncedCount && justSyncedCount > 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-emerald-900"
      >
        <div className="mx-auto flex max-w-7xl items-center gap-2 text-xs sm:text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span className="font-medium">{t('connectivity.syncedNotice')}</span>
        </div>
      </div>
    );
  }

  return null;
};
