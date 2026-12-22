import React from 'react';
import { Lock } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import { AdminShell, type LegacyAdminTab } from './admin/AdminShell.tsx';

export interface AdminConsoleProps {
  initialTab?: LegacyAdminTab;
  initialStewardRequestId?: string | null;
  refreshNonce?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  initialTab,
  initialStewardRequestId = null,
  refreshNonce = 0,
  onRefreshingChange,
}) => {
  const { userOverview } = useAuth();
  const { t } = useTranslation();

  if (!userOverview?.isPlatformAdmin) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-gs-surface rounded-2xl border border-gs-border text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-gs-text">{t('admin.accessRestrictedTitle')}</h2>
        <p className="text-sm text-gs-muted">{t('admin.accessRestrictedBody')}</p>
      </div>
    );
  }

  return (
    <AdminShell
      initialTab={initialTab}
      initialStewardRequestId={initialStewardRequestId}
      refreshNonce={refreshNonce}
      onRefreshingChange={onRefreshingChange}
    />
  );
};
