import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminAddPlaceApproverFs,
  adminGrantPlatformAdminFs,
  adminListRolesAndApproversFs,
  adminRemovePlaceApproverFs,
  adminRevokePlatformAdminFs,
  adminUpdatePlatformConfigDefaultsFs,
  getPlatformConfigDefaultsFs,
} from '../../lib/admin-repo.ts';
import type {
  AdminRoleRecord,
  PlaceApproverRecord,
  PlatformConfigDefaultsRecord,
} from '../../types.ts';
import { useAuth } from '../AuthContext.tsx';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface DirectoryUserOption {
  uid: string;
  email: string;
  displayName: string | null;
  status: string;
}

interface AdminPlatformConfigPanelProps {
  usersList: DirectoryUserOption[];
  refreshNonce?: number;
  onChanged?: () => Promise<void> | void;
}

type ActiveConfigSheet = null | 'policy' | 'add_admin' | 'add_approver';

function getAvatarInitial(label: string, email?: string): string {
  const source = (label || email || '?').trim();
  return source ? source.slice(0, 1).toUpperCase() : '?';
}

export const AdminPlatformConfigPanel: React.FC<AdminPlatformConfigPanelProps> = ({
  usersList,
  refreshNonce = 0,
  onChanged,
}) => {
  const { currentUser } = useAuth();
  const { t } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [isBootstrap, setIsBootstrap] = useState(false);
  const [admins, setAdmins] = useState<AdminRoleRecord[]>([]);
  const [approvers, setApprovers] = useState<PlaceApproverRecord[]>([]);
  const [config, setConfig] = useState<PlatformConfigDefaultsRecord | null>(null);

  const [activeSheet, setActiveSheet] = useState<ActiveConfigSheet>(null);
  const [minGroupInput, setMinGroupInput] = useState('5');
  const [thresholdInput, setThresholdInput] = useState('20');
  const [stewardRequestsEnabled, setStewardRequestsEnabled] = useState(false);
  const [configReason, setConfigReason] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const [selectedAdminUid, setSelectedAdminUid] = useState('');
  const [adminReason, setAdminReason] = useState('');
  const [selectedApproverUid, setSelectedApproverUid] = useState('');
  const [approverReason, setApproverReason] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const loadConfigAndRoles = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [rolesRes, cfgRes] = await Promise.all([
        adminListRolesAndApproversFs(),
        getPlatformConfigDefaultsFs(),
      ]);
      setAdmins(rolesRes.admins);
      setApprovers(rolesRes.placeApprovers);
      setIsBootstrap(rolesRes.isCurrentUserBootstrapAdmin);
      setConfig(cfgRes);
      setMinGroupInput(String(cfgRes.defaultMinGroupSize));
      setThresholdInput(String(cfgRes.defaultActivationThreshold));
      setStewardRequestsEnabled(cfgRes.stewardRequestsEnabled === true);
    } catch {
      setErrorMsg(t('admin.system.config.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadConfigAndRoles();
  }, [loadConfigAndRoles, refreshNonce]);

  const openPolicySheet = () => {
    if (config) {
      setMinGroupInput(String(config.defaultMinGroupSize));
      setThresholdInput(String(config.defaultActivationThreshold));
      setStewardRequestsEnabled(config.stewardRequestsEnabled === true);
    }
    setConfigReason('');
    setSheetError(null);
    setActiveSheet('policy');
  };

  const openAddAdminSheet = () => {
    setSelectedAdminUid('');
    setAdminReason('');
    setSheetError(null);
    setActiveSheet('add_admin');
  };

  const openAddApproverSheet = () => {
    setSelectedApproverUid('');
    setApproverReason('');
    setSheetError(null);
    setActiveSheet('add_approver');
  };

  const closeSheet = () => {
    if (savingConfig || busyAction === 'grant_admin' || busyAction === 'add_approver') return;
    setActiveSheet(null);
    setSheetError(null);
  };

  const handleSaveDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setSheetError(null);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const saved = await adminUpdatePlatformConfigDefaultsFs({
        defaultMinGroupSize: Number(minGroupInput),
        defaultActivationThreshold: Number(thresholdInput),
        stewardRequestsEnabled,
        reason: configReason,
      });
      setConfig(saved);
      setStewardRequestsEnabled(saved.stewardRequestsEnabled === true);
      setConfigReason('');
      setActiveSheet(null);
      setNoticeMsg(
        t('admin.system.config.savedNotice', {
          minGroup: saved.defaultMinGroupSize,
          threshold: saved.defaultActivationThreshold,
          stewards: saved.stewardRequestsEnabled ? 'ON' : 'OFF',
        }),
      );
      await onChanged?.();
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : t('admin.system.config.saveError'));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = usersList.find((u) => u.uid === selectedAdminUid);
    if (!target) {
      setSheetError(t('admin.system.config.selectUserError'));
      return;
    }
    setBusyAction('grant_admin');
    setSheetError(null);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminGrantPlatformAdminFs({
        targetUid: target.uid,
        targetEmail: target.email,
        reason: adminReason,
      });
      setSelectedAdminUid('');
      setAdminReason('');
      setActiveSheet(null);
      setNoticeMsg(t('admin.system.config.appointedAdminNotice', { email: target.email }));
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : t('admin.system.config.appointAdminError'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeAdmin = async (admin: AdminRoleRecord) => {
    setBusyAction(`revoke_admin_${admin.uid}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminRevokePlatformAdminFs({
        targetUid: admin.uid,
        targetEmail: admin.email,
        reason: 'Platform administrator role revoked via Admin Console',
      });
      setNoticeMsg(t('admin.system.config.revokedAdminNotice', { email: admin.email }));
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.system.config.revokeAdminError'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddApprover = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = usersList.find((u) => u.uid === selectedApproverUid);
    if (!target) {
      setSheetError(t('admin.system.config.selectUserError'));
      return;
    }
    setBusyAction('add_approver');
    setSheetError(null);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminAddPlaceApproverFs({
        targetUid: target.uid,
        targetEmail: target.email,
        targetDisplayName: target.displayName || target.email,
        reason: approverReason,
      });
      setSelectedApproverUid('');
      setApproverReason('');
      setActiveSheet(null);
      setNoticeMsg(t('admin.system.config.appointedApproverNotice', { email: target.email }));
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : t('admin.system.config.appointApproverError'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveApprover = async (approver: PlaceApproverRecord) => {
    setBusyAction(`remove_approver_${approver.uid}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminRemovePlaceApproverFs({
        targetUid: approver.uid,
        targetEmail: approver.email,
        reason: 'Place approver role removed via Admin Console',
      });
      setNoticeMsg(t('admin.system.config.removedApproverNotice', { email: approver.email }));
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('admin.system.config.removeApproverError'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const resolveAdminDisplayName = (adm: AdminRoleRecord): string => {
    if (
      currentUser &&
      (adm.uid === currentUser.uid ||
        (currentUser.email && adm.email.toLowerCase() === currentUser.email.toLowerCase()))
    ) {
      return t('admin.system.config.youLabel');
    }
    const matched = usersList.find(
      (u) =>
        u.uid === adm.uid ||
        (u.email && u.email.toLowerCase() === adm.email.toLowerCase()),
    );
    if (matched?.displayName) return matched.displayName;
    const localPart = adm.email.split('@')[0];
    return localPart ? localPart.charAt(0).toUpperCase() + localPart.slice(1) : adm.email;
  };

  const activeUserOptions = usersList.filter((u) => u.status === 'active');
  const displayThreshold = config?.defaultActivationThreshold ?? Number(thresholdInput || 20);
  const displayMinGroup = config?.defaultMinGroupSize ?? Number(minGroupInput || 5);
  const displayStewardRequestsEnabled = config?.stewardRequestsEnabled === true;

  return (
    <div className="space-y-3">
      {noticeMsg && (
        <div
          role="status"
          className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {/* 1. Community policy defaults (matching System.dc.html) */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5">
        <h3 className="text-[15px] font-bold text-gs-text">
          {t('admin.system.config.policyHeading')}
        </h3>
        <p className="text-xs text-gs-muted mt-0.5 mb-2">
          {t('admin.system.config.policySubtitle')}
        </p>

        {loading && !config ? (
          <div className="space-y-2.5 pt-2 border-t border-gs-border animate-pulse" aria-busy="true">
            <div className="h-4 w-40 rounded bg-gs-field" />
            <div className="h-3 w-32 rounded bg-gs-field" />
            <div className="h-4 w-44 rounded bg-gs-field mt-3" />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 min-h-[48px] py-2 border-t border-gs-border">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">
                  {t('admin.system.config.activationThreshold')}
                </div>
                <div className="text-xs text-gs-muted tabular-nums">
                  {t('admin.system.config.confirmedMembers', { count: displayThreshold })}
                </div>
              </div>
              <button
                type="button"
                onClick={openPolicySheet}
                className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center shrink-0 hover:bg-gs-field transition"
              >
                {t('admin.system.config.editButton')}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 min-h-[48px] py-2 border-t border-gs-border">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">
                  {t('admin.system.config.minGroupSize')}
                </div>
                <div className="text-xs text-gs-muted tabular-nums">
                  {t('admin.system.config.confirmedMembers', { count: displayMinGroup })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 min-h-[48px] py-2 border-t border-gs-border">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">
                  {t('admin.system.config.whoCreates')}
                </div>
                <div className="text-xs text-gs-muted">
                  {displayStewardRequestsEnabled
                    ? t('admin.system.config.requestsEnabled')
                    : t('admin.system.config.adminsOnly')}
                </div>
              </div>
            </div>

            {config?.updatedAt && (
              <p className="text-[11px] text-gs-muted tabular-nums pt-1">
                {t('admin.system.config.lastUpdated', {
                  time: new Date(config.updatedAt).toLocaleString(),
                })}
              </p>
            )}
          </>
        )}
      </section>

      {/* 2. Platform administrators (matching System.dc.html) */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5">
        <h3 className="text-[15px] font-bold text-gs-text tabular-nums">
          {t('admin.system.config.adminsHeading', { count: admins.length })}
        </h3>
        <p className="text-xs text-gs-muted mt-0.5 mb-2">
          {t('admin.system.config.adminsSubtitle')}
        </p>

        {loading && admins.length === 0 ? (
          <div className="py-3 border-t border-gs-border animate-pulse space-y-2" aria-busy="true">
            <div className="h-4 w-36 rounded bg-gs-field" />
            <div className="h-3 w-48 rounded bg-gs-field" />
          </div>
        ) : (
          <div>
            {admins.map((adm) => {
              const displayName = resolveAdminDisplayName(adm);
              return (
                <div
                  key={adm.uid}
                  className="flex items-center gap-3 min-h-[56px] py-2 border-t border-gs-border"
                >
                  <div
                    aria-hidden="true"
                    className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center font-bold text-sm shrink-0"
                  >
                    {getAvatarInitial(displayName, adm.email)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-gs-text truncate">
                      {displayName}
                    </div>
                    <div className="text-xs text-gs-muted truncate">{adm.email}</div>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green shrink-0">
                    {t('admin.system.config.badgeAdmin')}
                  </span>
                  {isBootstrap && !adm.isBootstrap && (
                    <button
                      type="button"
                      disabled={busyAction === `revoke_admin_${adm.uid}`}
                      onClick={() => void handleRevokeAdmin(adm)}
                      aria-label={t('admin.system.config.revokeAdminAria', { email: adm.email })}
                      className="h-11 w-11 -mr-1.5 rounded-full text-gs-error-fg hover:bg-gs-error-bg inline-flex items-center justify-center shrink-0 transition disabled:opacity-60"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {isBootstrap && (
          <div className="pt-2">
            <button
              type="button"
              onClick={openAddAdminSheet}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center hover:bg-gs-field transition"
            >
              {t('admin.system.config.addAdminButton')}
            </button>
          </div>
        )}
      </section>

      {/* 3. Place approvers (matching System.dc.html) */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5">
        <h3 className="text-[15px] font-bold text-gs-text tabular-nums">
          {t('admin.system.config.approversHeading', { count: approvers.length })}
        </h3>
        <p className="text-xs text-gs-muted mt-0.5 mb-2">
          {t('admin.system.config.approversSubtitle')}
        </p>

        {loading && approvers.length === 0 ? (
          <div className="py-3 border-t border-gs-border animate-pulse space-y-2" aria-busy="true">
            <div className="h-4 w-36 rounded bg-gs-field" />
            <div className="h-3 w-48 rounded bg-gs-field" />
          </div>
        ) : approvers.length === 0 ? (
          <div className="py-3 border-t border-gs-border text-xs text-gs-muted">
            {t('admin.system.config.emptyApprovers')}
          </div>
        ) : (
          <div>
            {approvers.map((app) => {
              const displayName = app.displayName || app.email;
              return (
                <div
                  key={app.uid}
                  className="flex items-center gap-3 min-h-[56px] py-2 border-t border-gs-border"
                >
                  <div
                    aria-hidden="true"
                    className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center font-bold text-sm shrink-0"
                  >
                    {getAvatarInitial(displayName, app.email)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-gs-text truncate">
                      {displayName}
                    </div>
                    <div className="text-xs text-gs-muted truncate">{app.email}</div>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green shrink-0">
                    {t('admin.system.config.badgeInterim')}
                  </span>
                  {isBootstrap && !app.uid.startsWith('fallback_') && (
                    <button
                      type="button"
                      disabled={busyAction === `remove_approver_${app.uid}`}
                      onClick={() => void handleRemoveApprover(app)}
                      aria-label={t('admin.system.config.removeApproverAria', { email: app.email })}
                      className="h-11 w-11 -mr-1.5 rounded-full text-gs-error-fg hover:bg-gs-error-bg inline-flex items-center justify-center shrink-0 transition disabled:opacity-60"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {isBootstrap && (
          <div className="pt-2">
            <button
              type="button"
              onClick={openAddApproverSheet}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center hover:bg-gs-field transition"
            >
              {t('admin.system.config.addApproverButton')}
            </button>
          </div>
        )}
      </section>

      {/* Sheet 1: Edit policy defaults */}
      {activeSheet === 'policy' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-policy-sheet-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={closeSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />

            <div className="flex items-center justify-between gap-2">
              <h3 id="config-policy-sheet-title" className="text-lg font-bold text-gs-text">
                {t('admin.system.config.editSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={closeSheet}
                disabled={savingConfig}
                aria-label={t('admin.system.config.closeSheetAria')}
                className="min-h-11 min-w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {sheetError && (
              <div
                role="alert"
                className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{sheetError}</span>
              </div>
            )}

            <form onSubmit={handleSaveDefaults} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cfg-threshold-input"
                    className="block text-xs font-semibold text-gs-text mb-1"
                  >
                    {t('admin.system.config.thresholdInputLabel')}
                  </label>
                  <input
                    id="cfg-threshold-input"
                    type="number"
                    min={5}
                    max={500}
                    required
                    value={thresholdInput}
                    onChange={(e) => setThresholdInput(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cfg-min-group-input"
                    className="block text-xs font-semibold text-gs-text mb-1"
                  >
                    {t('admin.system.config.minGroupInputLabel')}
                  </label>
                  <input
                    id="cfg-min-group-input"
                    type="number"
                    min={5}
                    max={100}
                    required
                    value={minGroupInput}
                    onChange={(e) => setMinGroupInput(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gs-text">
                    {t('admin.system.config.stewardSwitchTitle')}
                  </p>
                  <p className="text-xs text-gs-muted mt-0.5">
                    {t('admin.system.config.stewardSwitchHint')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={stewardRequestsEnabled}
                  onClick={() => setStewardRequestsEnabled((prev) => !prev)}
                  className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition shrink-0 ${
                    stewardRequestsEnabled
                      ? 'bg-gs-green text-gs-surface border-gs-green'
                      : 'bg-gs-surface text-gs-text border-gs-border'
                  }`}
                >
                  {stewardRequestsEnabled
                    ? t('admin.system.config.stewardOn')
                    : t('admin.system.config.stewardOff')}
                </button>
              </div>

              <div>
                <label
                  htmlFor="cfg-policy-reason"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  {t('admin.system.config.reasonLabel')}
                </label>
                <input
                  id="cfg-policy-reason"
                  type="text"
                  required
                  minLength={3}
                  maxLength={240}
                  value={configReason}
                  onChange={(e) => setConfigReason(e.target.value)}
                  placeholder={t('admin.system.config.policyReasonPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeSheet}
                  disabled={savingConfig}
                  className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-field transition disabled:opacity-60"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingConfig || configReason.trim().length < 3}
                  className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 transition disabled:opacity-60"
                >
                  {savingConfig ? t('common.saving') : t('admin.system.config.saveDefaults')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sheet 2: Add administrator */}
      {activeSheet === 'add_admin' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-add-admin-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={closeSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />

            <div className="flex items-center justify-between gap-2">
              <h3 id="config-add-admin-title" className="text-lg font-bold text-gs-text">
                {t('admin.system.config.addAdminSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={closeSheet}
                disabled={busyAction === 'grant_admin'}
                aria-label={t('admin.system.config.closeSheetAria')}
                className="min-h-11 min-w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {sheetError && (
              <div
                role="alert"
                className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{sheetError}</span>
              </div>
            )}

            <form onSubmit={handleGrantAdmin} className="space-y-3.5">
              <div>
                <label
                  htmlFor="cfg-select-admin"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  {t('admin.system.config.selectAccountLabel')}
                </label>
                <select
                  id="cfg-select-admin"
                  required
                  value={selectedAdminUid}
                  onChange={(e) => setSelectedAdminUid(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="">{t('admin.system.config.selectAccountPlaceholder')}</option>
                  {activeUserOptions.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName ? `${u.displayName} (${u.email})` : u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cfg-admin-reason"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  {t('admin.system.config.reasonLabel')}
                </label>
                <input
                  id="cfg-admin-reason"
                  type="text"
                  required
                  minLength={3}
                  maxLength={240}
                  value={adminReason}
                  onChange={(e) => setAdminReason(e.target.value)}
                  placeholder={t('admin.system.config.adminReasonPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeSheet}
                  disabled={busyAction === 'grant_admin'}
                  className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-field transition disabled:opacity-60"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'grant_admin' || !selectedAdminUid || adminReason.trim().length < 3}
                  className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 transition disabled:opacity-60"
                >
                  {busyAction === 'grant_admin'
                    ? t('common.saving')
                    : t('admin.system.config.appointAdminSubmit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sheet 3: Add approver */}
      {activeSheet === 'add_approver' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-add-approver-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={closeSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />

            <div className="flex items-center justify-between gap-2">
              <h3 id="config-add-approver-title" className="text-lg font-bold text-gs-text">
                {t('admin.system.config.addApproverSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={closeSheet}
                disabled={busyAction === 'add_approver'}
                aria-label={t('admin.system.config.closeSheetAria')}
                className="min-h-11 min-w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {sheetError && (
              <div
                role="alert"
                className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{sheetError}</span>
              </div>
            )}

            <form onSubmit={handleAddApprover} className="space-y-3.5">
              <div>
                <label
                  htmlFor="cfg-select-approver"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  {t('admin.system.config.selectAccountLabel')}
                </label>
                <select
                  id="cfg-select-approver"
                  required
                  value={selectedApproverUid}
                  onChange={(e) => setSelectedApproverUid(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="">{t('admin.system.config.selectAccountPlaceholder')}</option>
                  {activeUserOptions.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName ? `${u.displayName} (${u.email})` : u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cfg-approver-reason"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  {t('admin.system.config.reasonLabel')}
                </label>
                <input
                  id="cfg-approver-reason"
                  type="text"
                  required
                  minLength={3}
                  maxLength={240}
                  value={approverReason}
                  onChange={(e) => setApproverReason(e.target.value)}
                  placeholder={t('admin.system.config.approverReasonPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeSheet}
                  disabled={busyAction === 'add_approver'}
                  className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-field transition disabled:opacity-60"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={
                    busyAction === 'add_approver' ||
                    !selectedApproverUid ||
                    approverReason.trim().length < 3
                  }
                  className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 transition disabled:opacity-60"
                >
                  {busyAction === 'add_approver'
                    ? t('common.saving')
                    : t('admin.system.config.addApproverSubmit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
