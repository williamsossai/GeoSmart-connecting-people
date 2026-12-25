import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { auth } from '../lib/firebase.ts';
import { useAuth } from './AuthContext.tsx';
import {
  getFamilyInvitationNotificationStateFs,
  markFamilyInvitationActivityReadFs,
  setFamilyInvitationAlertsEnabledFs,
} from '../lib/firestore-repo.ts';

interface InvitationNotificationState {
  pendingCount: number;
  groupsPendingCount: number;
  hasUnreadActivity: boolean;
  alertsEnabled: boolean;
}

interface InvitationNotificationsContextValue extends InvitationNotificationState {
  refreshInvitationNotifications: () => Promise<void>;
  markInvitationActivityRead: () => Promise<void>;
  updateInvitationAlerts: (enabled: boolean) => Promise<void>;
}

const defaultState: InvitationNotificationState = {
  pendingCount: 0,
  groupsPendingCount: 0,
  hasUnreadActivity: false,
  alertsEnabled: true,
};

const InvitationNotificationsContext = createContext<InvitationNotificationsContextValue | null>(null);
export const INVITATION_NOTIFICATIONS_CHANGED = 'geosmart:invitation-notifications-changed';

export const notifyInvitationNotificationsChanged = () => {
  window.dispatchEvent(new Event(INVITATION_NOTIFICATIONS_CHANGED));
};

export const InvitationNotificationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, emailVerificationRequired } = useAuth();
  const [state, setState] = useState<InvitationNotificationState>(defaultState);

  const isVerifiedReady = Boolean(currentUser?.uid && !emailVerificationRequired);

  const refreshInvitationNotifications = useCallback(async () => {
    if (
      !currentUser?.uid ||
      emailVerificationRequired ||
      !auth.currentUser ||
      auth.currentUser.uid !== currentUser.uid ||
      !auth.currentUser.emailVerified
    ) {
      setState(defaultState);
      return;
    }
    const activeUid = currentUser.uid;
    try {
      const data = await getFamilyInvitationNotificationStateFs(activeUid);
      if (auth.currentUser?.uid !== activeUid) return;
      setState({
        pendingCount: Number(data.pendingCount || 0),
        groupsPendingCount: Number(data.groupsPendingCount || 0),
        hasUnreadActivity: Boolean(data.hasUnreadActivity),
        alertsEnabled: Boolean(data.alertsEnabled),
      });
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== activeUid) {
        setState(defaultState);
        return;
      }
      console.error('Failed to refresh invitation notifications:', error);
    }
  }, [currentUser?.uid, emailVerificationRequired]);

  useEffect(() => {
    if (!isVerifiedReady) {
      setState(defaultState);
      return;
    }
    const initialTimer = window.setTimeout(() => void refreshInvitationNotifications(), 500);
    const intervalId = window.setInterval(() => void refreshInvitationNotifications(), 120_000);
    const onFocus = () => void refreshInvitationNotifications();
    const onChanged = () => void refreshInvitationNotifications();
    window.addEventListener('focus', onFocus);
    window.addEventListener(INVITATION_NOTIFICATIONS_CHANGED, onChanged);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(INVITATION_NOTIFICATIONS_CHANGED, onChanged);
    };
  }, [isVerifiedReady, refreshInvitationNotifications]);

  const markInvitationActivityRead = useCallback(async () => {
    if (!currentUser?.uid || emailVerificationRequired) return;
    try {
      await markFamilyInvitationActivityReadFs(currentUser.uid);
      setState((current) => ({ ...current, hasUnreadActivity: false }));
    } catch (error) {
      console.error('Failed to clear invitation activity:', error);
    }
  }, [currentUser?.uid, emailVerificationRequired]);

  const updateInvitationAlerts = useCallback(async (enabled: boolean) => {
    if (!currentUser?.uid || emailVerificationRequired) {
      throw new Error('Sign in with a verified email to update invitation alerts.');
    }
    await setFamilyInvitationAlertsEnabledFs(currentUser.uid, enabled);
    setState((current) => ({ ...current, alertsEnabled: enabled }));
  }, [currentUser?.uid, emailVerificationRequired]);

  return (
    <InvitationNotificationsContext.Provider value={{
      ...state,
      refreshInvitationNotifications,
      markInvitationActivityRead,
      updateInvitationAlerts,
    }}>
      {children}
    </InvitationNotificationsContext.Provider>
  );
};

export const useInvitationNotifications = () => {
  const context = useContext(InvitationNotificationsContext);
  if (!context) throw new Error('useInvitationNotifications must be used within InvitationNotificationsProvider.');
  return context;
};
