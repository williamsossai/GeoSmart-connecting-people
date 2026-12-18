export interface InvitationAcceptanceState {
  status?: string | null;
  acceptedByUid?: string | null;
}

/**
 * Returns true only when this exact user has already accepted the invitation.
 * Used to make acceptance retries safe without allowing another user to claim
 * an invitation that has already been accepted.
 */
export function isInvitationAcceptedBy(
  invitation: InvitationAcceptanceState,
  uid: string,
): boolean {
  return Boolean(uid) && invitation.status === 'accepted' && invitation.acceptedByUid === uid;
}
