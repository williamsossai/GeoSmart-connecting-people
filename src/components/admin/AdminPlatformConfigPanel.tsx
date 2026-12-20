import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Shield,
  Sliders,
  Trash2,
  UserPlus,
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

interface DirectoryUserOption {
  uid: string;
  email: string;
  displayName: string | null;
  status: string;
}

interface AdminPlatformConfigPanelProps {
  usersList: DirectoryUserOption[];
  onChanged?: () => Promise<void> | void;
}

export const AdminPlatformConfigPanel: React.FC<AdminPlatformConfigPanelProps> = ({
  usersList,
  onChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [isBootstrap, setIsBootstrap] = useState(false);
  const [admins, setAdmins] = useState<AdminRoleRecord[]>([]);
  const [approvers, setApprovers] = useState<PlaceApproverRecord[]>([]);
  const [config, setConfig] = useState<PlatformConfigDefaultsRecord | null>(null);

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
      setErrorMsg("We couldn't load platform configuration right now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfigAndRoles();
  }, [loadConfigAndRoles]);

  const handleSaveDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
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
      setNoticeMsg(
        `Saved platform settings: minimum group size ${saved.defaultMinGroupSize}, activation threshold ${saved.defaultActivationThreshold}, steward requests ${saved.stewardRequestsEnabled ? 'ON' : 'OFF'}.`,
      );
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't save platform defaults.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = usersList.find((u) => u.uid === selectedAdminUid);
    if (!target) {
      setErrorMsg('Select a user account first.');
      return;
    }
    setBusyAction('grant_admin');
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
      setNoticeMsg(`Appointed ${target.email} as a platform administrator.`);
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't appoint platform administrator.");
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
      setNoticeMsg(`Removed platform administrator access for ${admin.email}.`);
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't revoke administrator access.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddApprover = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = usersList.find((u) => u.uid === selectedApproverUid);
    if (!target) {
      setErrorMsg('Select a user account first.');
      return;
    }
    setBusyAction('add_approver');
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
      setNoticeMsg(`Appointed ${target.email} as a place approver.`);
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't appoint place approver.");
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
      setNoticeMsg(`Removed place approver role for ${approver.email}.`);
      await loadConfigAndRoles();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't remove place approver.");
    } finally {
      setBusyAction(null);
    }
  };

  const activeUserOptions = usersList.filter((u) => u.status === 'active');

  return (
    <div className="space-y-6">
      {noticeMsg && (
        <div className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 1. Platform Policy Defaults (Privacy Rule 15) */}
      <form
        onSubmit={handleSaveDefaults}
        className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4"
      >
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
            <Sliders className="w-4 h-4 text-gs-green shrink-0" />
            <span>Community Policy Defaults</span>
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Default thresholds for newly proposed communities. Backend rules enforce Privacy Rule 15: minimum group size at least 5, and activation threshold never lower than minimum group size.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gs-text mb-1">
              Default Minimum Group Size (5–100)
            </label>
            <input
              type="number"
              min={5}
              max={100}
              required
              value={minGroupInput}
              onChange={(e) => setMinGroupInput(e.target.value)}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gs-text mb-1">
              Default Activation Threshold (5–500)
            </label>
            <input
              type="number"
              min={5}
              max={500}
              required
              value={thresholdInput}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setThresholdInput(e.target.value)}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
            />
          </div>
        </div>

        {/* Feature switch: Steward requests (OFF for pilot) */}
        <div className="rounded-xl border border-gs-border bg-gs-bg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gs-text">
              Allow community steward requests
            </p>
            <p className="text-xs text-gs-muted mt-0.5">
              Keep OFF during the pilot. While OFF, the “Start or steward a community” form and every entry point stay hidden, and only platform administrators can create communities and invite stewards directly.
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
            {stewardRequestsEnabled ? 'ON (accepting requests)' : 'OFF (pilot mode)'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input
            type="text"
            required
            minLength={3}
            maxLength={240}
            value={configReason}
            onChange={(e) => setConfigReason(e.target.value)}
            placeholder="Reason for updating policy defaults (logged in audit trail)..."
            className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
          />
          <button
            type="submit"
            disabled={savingConfig || loading}
            className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60 shrink-0"
          >
            {savingConfig ? 'Saving...' : 'Save Defaults'}
          </button>
        </div>

        {config?.updatedAt && (
          <p className="text-[11px] text-gs-muted tabular-nums">
            Last updated {new Date(config.updatedAt).toLocaleString()}
          </p>
        )}
      </form>

      {/* 2. Platform Administrators Roster */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
            <Shield className="w-4 h-4 text-gs-green shrink-0" />
            <span>Platform Administrators ({admins.length})</span>
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Backed by the Firestore <span className="font-mono">admins</span> collection. Only the bootstrap administrator can add or revoke admin roles.
          </p>
        </div>

        <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
          {admins.map((adm) => (
            <div
              key={adm.uid}
              className="p-3.5 bg-gs-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-gs-text break-all">{adm.email}</p>
                <p className="text-[11px] text-gs-muted">
                  {adm.isBootstrap ? 'Bootstrap administrator (cannot be removed)' : `Appointed ${adm.createdAt ? new Date(adm.createdAt).toLocaleDateString() : 'via Firestore'}`}
                </p>
              </div>
              {isBootstrap && !adm.isBootstrap && (
                <button
                  type="button"
                  disabled={busyAction === `revoke_admin_${adm.uid}`}
                  onClick={() => void handleRevokeAdmin(adm)}
                  className="min-h-11 px-3.5 py-2 rounded-full border border-gs-error-fg text-gs-error-fg bg-gs-surface text-xs font-semibold hover:bg-gs-error-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))}
        </div>

        {isBootstrap && (
          <form onSubmit={handleGrantAdmin} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
            <select
              value={selectedAdminUid}
              onChange={(e) => setSelectedAdminUid(e.target.value)}
              aria-label="Select user to appoint as platform administrator"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
            >
              <option value="">Select user account...</option>
              {activeUserOptions.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName ? `${u.displayName} (${u.email})` : u.email}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              minLength={3}
              maxLength={240}
              value={adminReason}
              onChange={(e) => setAdminReason(e.target.value)}
              placeholder="Reason for appointing admin..."
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
            />
            <button
              type="submit"
              disabled={busyAction === 'grant_admin'}
              className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Appoint Admin</span>
            </button>
          </form>
        )}
      </div>

      {/* 3. Place Approvers Roster */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
            <MapPin className="w-4 h-4 text-gs-green shrink-0" />
            <span>Place Approvers ({approvers.length})</span>
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Place approvers can verify submitted place facts and approve sensitive land/leadership community resources.
          </p>
        </div>

        <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
          {approvers.map((app) => (
            <div
              key={app.uid}
              className="p-3.5 bg-gs-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-gs-text break-words">
                  {app.displayName} <span className="font-mono font-normal text-gs-muted">({app.email})</span>
                </p>
                <p className="text-[11px] text-gs-muted break-words">
                  {app.reason || 'Appointed place approver'}
                </p>
              </div>
              {isBootstrap && !app.uid.startsWith('fallback_') && (
                <button
                  type="button"
                  disabled={busyAction === `remove_approver_${app.uid}`}
                  onClick={() => void handleRemoveApprover(app)}
                  className="min-h-11 px-3.5 py-2 rounded-full border border-gs-error-fg text-gs-error-fg bg-gs-surface text-xs font-semibold hover:bg-gs-error-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          ))}
        </div>

        {isBootstrap && (
          <form onSubmit={handleAddApprover} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
            <select
              value={selectedApproverUid}
              onChange={(e) => setSelectedApproverUid(e.target.value)}
              aria-label="Select user to appoint as place approver"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
            >
              <option value="">Select user account...</option>
              {activeUserOptions.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName ? `${u.displayName} (${u.email})` : u.email}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              minLength={3}
              maxLength={240}
              value={approverReason}
              onChange={(e) => setApproverReason(e.target.value)}
              placeholder="Reason for appointing approver..."
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
            />
            <button
              type="submit"
              disabled={busyAction === 'add_approver'}
              className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Approver</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
