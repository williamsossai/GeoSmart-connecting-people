import { Resend } from 'resend';
import firebaseConfig from '../../firebase-applet-config.json';

const DEFAULT_EMAIL_FROM = 'GeoSmart <no-reply@mail.alphaonesolutions.co.uk>';
const GEOSMART_APP_URL = 'https://geosmart.alphaonesolutions.co.uk';
const WELCOME_EMAIL_SUBJECT = 'Welcome to GeoSmart \u2013 Your relationships, connected.';
const MAX_WELCOME_ATTEMPTS = 5;
const STALE_SENDING_LOCK_MS = 2 * 60 * 1000;

export interface WelcomeEmailInput {
  uid: string;
  email: string;
  tokenDisplayName?: string;
  idToken: string;
}

export type WelcomeEmailResult =
  | { status: 'sent'; providerMessageId: string }
  | { status: 'already_sent'; providerMessageId: string }
  | { status: 'in_progress' }
  | { status: 'skipped'; reason: 'not_eligible' | 'max_attempts_reached' }
  | { status: 'failed'; retryable: boolean; error: string };

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  timestampValue?: string;
}

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

interface FirestoreCommitResponse {
  writeResults?: Array<{ updateTime?: string }>;
  commitTime?: string;
}

function getFirestoreBaseUrl(): string {
  const projectId = encodeURIComponent(firebaseConfig.projectId);
  const databaseId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;
}

function getDocResourceName(docPath: string): string {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${firebaseConfig.projectId}/databases/${databaseId}/documents/${docPath}`;
}

async function getFirestoreDocAsUser(
  docPath: string,
  idToken: string,
): Promise<{ status: number; doc: FirestoreRestDocument | null }> {
  const response = await fetch(`${getFirestoreBaseUrl()}/${docPath}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!response.ok) {
    return { status: response.status, doc: null };
  }
  const data = (await response.json()) as FirestoreRestDocument;
  return { status: response.status, doc: data };
}

async function commitDocUpdateWithPrecondition(params: {
  docPath: string;
  idToken: string;
  expectedUpdateTime: string;
  fields: Record<string, FirestoreRestValue>;
  serverTimestampFields: string[];
}): Promise<{ ok: boolean; status: number; updateTime?: string; errorText?: string }> {
  const fieldPaths = Object.keys(params.fields);
  const body = {
    writes: [
      {
        update: {
          name: getDocResourceName(params.docPath),
          fields: params.fields,
        },
        updateMask: {
          fieldPaths,
        },
        updateTransforms: params.serverTimestampFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        })),
        currentDocument: {
          updateTime: params.expectedUpdateTime,
        },
      },
    ],
  };

  const response = await fetch(`${getFirestoreBaseUrl()}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    return { ok: false, status: response.status, errorText };
  }

  const parsed = (await response.json()) as FirestoreCommitResponse;
  const newUpdateTime = parsed.writeResults?.[0]?.updateTime || parsed.commitTime;
  return { ok: true, status: response.status, updateTime: newUpdateTime };
}

function readStringField(doc: FirestoreRestDocument | null, key: string): string {
  return doc?.fields?.[key]?.stringValue?.trim() || '';
}

function readIntField(doc: FirestoreRestDocument | null, key: string): number {
  const raw = doc?.fields?.[key]?.integerValue;
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function readTimestampMs(doc: FirestoreRestDocument | null, key: string): number | null {
  const raw = doc?.fields?.[key]?.timestampValue;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFirstName(candidate: string, email: string): string | null {
  const cleaned = candidate.replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return null;
  const firstToken = cleaned.split(/\s+/)[0] || '';
  if (firstToken.length < 2 || firstToken.length > 50) return null;
  const lower = firstToken.toLowerCase();
  if (lower === 'user' || lower === 'member' || lower === 'admin' || lower === 'guest') {
    return null;
  }
  const emailLocal = (email.split('@')[0] || '').trim().toLowerCase();
  // Avoid greeting someone by a raw email handle like "john.doe1984" if no real name was provided
  if (lower === emailLocal && /[0-9._+-]/.test(firstToken)) {
    return null;
  }
  return firstToken;
}

function resolveFirstName(
  userDoc: FirestoreRestDocument | null,
  tokenDisplayName: string | undefined,
  email: string,
): string | null {
  const fromDocFirst = readStringField(userDoc, 'firstName');
  const fromDocDisplay = readStringField(userDoc, 'displayName');
  const candidates = [fromDocFirst, fromDocDisplay, tokenDisplayName || ''];
  for (const candidate of candidates) {
    const valid = sanitizeFirstName(candidate, email);
    if (valid) return valid;
  }
  return null;
}

function buildWelcomeEmailContent(firstName: string | null): {
  subject: string;
  html: string;
  text: string;
} {
  const greetingText = firstName ? `Hi ${firstName},` : 'Hello,';
  const greetingHtml = firstName ? `Hi ${escapeHtml(firstName)},` : 'Hello,';

  const text = [
    greetingText,
    '',
    'Welcome to GeoSmart. Your email is verified and your private space is ready.',
    '',
    'GeoSmart helps you keep your relationships, roots, and family history connected in one trusted place:',
    '',
    '- Personal profile: Start with a private profile where you stay in control of what is shared and with whom.',
    '- Family connections: Build your family tree, invite relatives, and grow branches together with clear permissions.',
    '- Heritage and places: Record your home place, current residence, and the places that shape your story.',
    '- Communities: Link with hometowns, clans, and associations on your own terms whenever you choose.',
    '- Stories and memories: Preserve written stories, photos, and voice notes so family memories stay alive for future generations.',
    '',
    `Open GeoSmart: ${GEOSMART_APP_URL}`,
    '',
    'Everything in GeoSmart is private by default. You can export your data or delete your account at any time.',
    '',
    'Warm regards,',
    'The GeoSmart Team',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(WELCOME_EMAIL_SUBJECT)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f6f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2620;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f7f5;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8e4;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background-color:#1f6f4a;padding:28px 28px 24px 28px;text-align:left;">
                <p style="margin:0;font-size:22px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;">GeoSmart</p>
                <p style="margin:6px 0 0 0;font-size:14px;color:#e3f3eb;">Your relationships, connected.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 14px 0;font-size:16px;line-height:1.5;font-weight:600;color:#1b2620;">${greetingHtml}</p>
                <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334139;">
                  Welcome to GeoSmart. Your email is verified and your private space is ready to help you keep your people, roots, and heritage connected.
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px 0;background-color:#f7faf8;border:1px solid #e2ece6;border-radius:12px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 10px 0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#1f6f4a;">What you can build in GeoSmart</p>
                      <ul style="margin:0;padding:0 0 0 18px;font-size:14px;line-height:1.65;color:#2c3a32;">
                        <li style="margin-bottom:8px;"><strong>Personal profile:</strong> Keep a private profile where you control every detail you share.</li>
                        <li style="margin-bottom:8px;"><strong>Family connections:</strong> Build your family tree, invite relatives, and grow shared branches with clear permissions.</li>
                        <li style="margin-bottom:8px;"><strong>Heritage &amp; places:</strong> Link your primary home place, current city, and the places meaningful to your lineage.</li>
                        <li style="margin-bottom:8px;"><strong>Communities:</strong> Connect voluntarily with hometowns, clans, and associations whenever you are ready.</li>
                        <li style="margin-bottom:0;"><strong>Stories &amp; memories:</strong> Save written stories, photos, and voice notes for the generations to come.</li>
                      </ul>
                    </td>
                  </tr>
                </table>

                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 22px 0;">
                  <tr>
                    <td style="border-radius:9999px;background-color:#1f6f4a;">
                      <a href="${GEOSMART_APP_URL}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9999px;">Open GeoSmart</a>
                    </td>
                  </tr>
                </table>

                <p style="margin:0 0 14px 0;font-size:13px;line-height:1.6;color:#55665d;">
                  Or visit directly: <a href="${GEOSMART_APP_URL}" style="color:#1f6f4a;text-decoration:underline;">${GEOSMART_APP_URL}</a>
                </p>

                <p style="margin:0;padding-top:16px;border-top:1px solid #e6ece8;font-size:12px;line-height:1.6;color:#62736a;">
                  Everything in GeoSmart is private by default. You remain in full control of your records, with data export and full account deletion available at any time.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    subject: WELCOME_EMAIL_SUBJECT,
    html,
    text,
  };
}

function clampError(message: string): string {
  return message.replace(/[\r\n]+/g, ' ').trim().slice(0, 280);
}

export async function sendWelcomeEmailForVerifiedUser(
  input: WelcomeEmailInput,
): Promise<WelcomeEmailResult> {
  const deliveryDocPath = `users/${input.uid}/emailDeliveries/welcome`;

  // 1. Read existing delivery tracking doc as the verified user (enforces Firestore rules)
  const existingRes = await getFirestoreDocAsUser(deliveryDocPath, input.idToken);
  if (existingRes.status === 404 || !existingRes.doc) {
    // Existing users created before this feature do not have an emailDeliveries/welcome doc.
    // Never send retroactive welcome emails.
    return { status: 'skipped', reason: 'not_eligible' };
  }

  const existingDoc = existingRes.doc;
  const currentStatus = readStringField(existingDoc, 'status');
  const currentAttempts = readIntField(existingDoc, 'attemptCount');
  const existingProviderId = readStringField(existingDoc, 'providerMessageId');
  const existingKey = readStringField(existingDoc, 'idempotencyKey') || `welcome-email-${input.uid}`;
  const existingLastError = readStringField(existingDoc, 'lastError');
  const lastAttemptMs = readTimestampMs(existingDoc, 'lastAttemptAt');

  if (currentStatus === 'sent') {
    return { status: 'already_sent', providerMessageId: existingProviderId };
  }

  if (currentAttempts >= MAX_WELCOME_ATTEMPTS) {
    return { status: 'skipped', reason: 'max_attempts_reached' };
  }

  if (
    currentStatus === 'sending' &&
    lastAttemptMs !== null &&
    Date.now() - lastAttemptMs < STALE_SENDING_LOCK_MS
  ) {
    return { status: 'in_progress' };
  }

  if (!existingDoc.updateTime) {
    return {
      status: 'failed',
      retryable: true,
      error: 'Could not read delivery lock version.',
    };
  }

  const nextAttempt = currentAttempts + 1;
  // Reuse the same idempotency key on ambiguous/5xx retries so Resend deduplicates,
  // and rotate only if the prior failure was a definite non-sent 4xx error (e.g. unverified sender/config).
  const idempotencyKey =
    currentStatus === 'failed' && existingLastError.startsWith('4xx:')
      ? `welcome-email-${input.uid}-a${nextAttempt}`
      : existingKey;

  // 2. Acquire an atomic concurrency lock using Firestore optimistic concurrency (updateTime precondition)
  const lockCommit = await commitDocUpdateWithPrecondition({
    docPath: deliveryDocPath,
    idToken: input.idToken,
    expectedUpdateTime: existingDoc.updateTime,
    fields: {
      status: { stringValue: 'sending' },
      attemptCount: { integerValue: String(nextAttempt) },
      idempotencyKey: { stringValue: idempotencyKey },
      lastError: { stringValue: '' },
    },
    serverTimestampFields: ['lastAttemptAt', 'updatedAt'],
  });

  if (!lockCommit.ok) {
    // 400 FAILED_PRECONDITION or 409 ABORTED means another concurrent request won the lock first
    if (lockCommit.status === 400 || lockCommit.status === 409) {
      return { status: 'in_progress' };
    }
    console.error('Failed to acquire welcome email lock in Firestore:', lockCommit.status);
    return {
      status: 'failed',
      retryable: true,
      error: 'Could not lock welcome email state.',
    };
  }

  const lockUpdateTime = lockCommit.updateTime;

  const markFailed = async (reason: string) => {
    if (!lockUpdateTime) return;
    await commitDocUpdateWithPrecondition({
      docPath: deliveryDocPath,
      idToken: input.idToken,
      expectedUpdateTime: lockUpdateTime,
      fields: {
        status: { stringValue: 'failed' },
        lastError: { stringValue: clampError(reason) },
      },
      serverTimestampFields: ['updatedAt'],
    }).catch((err) => {
      console.error('Failed to persist welcome email failure state:', err);
    });
  };

  // 3. Validate server-side Resend configuration
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const emailFrom = process.env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM;

  if (!apiKey) {
    console.warn('Welcome email skipped: RESEND_API_KEY is not configured on the server.');
    await markFailed('4xx: RESEND_API_KEY is not configured on the server.');
    return {
      status: 'failed',
      retryable: true,
      error: 'Welcome email service is not configured yet.',
    };
  }

  // 4. Read user's profile doc for firstName personalization (non-fatal if unavailable)
  const userDocRes = await getFirestoreDocAsUser(`users/${input.uid}`, input.idToken).catch(() => ({
    status: 0,
    doc: null,
  }));
  const firstName = resolveFirstName(userDocRes.doc, input.tokenDisplayName, input.email);
  const { subject, html, text } = buildWelcomeEmailContent(firstName);

  // 5. Send email via Resend backend SDK with idempotency key
  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send(
      {
        from: emailFrom,
        to: [input.email],
        subject,
        html,
        text,
      },
      {
        idempotencyKey,
      },
    );

    if (error || !data?.id) {
      const statusCode = (error as { statusCode?: number } | null)?.statusCode;
      const errMessage = error?.message || 'Resend rejected the welcome email request.';
      const prefix =
        typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500 && statusCode !== 429
          ? '4xx: '
          : '';
      console.error('Resend welcome email delivery failed:', {
        uid: input.uid,
        statusCode: statusCode ?? null,
        message: errMessage,
      });
      await markFailed(`${prefix}${errMessage}`);
      return {
        status: 'failed',
        retryable: true,
        error: 'Welcome email delivery failed. It will be retried safely.',
      };
    }

    // 6. Mark permanently sent in Firestore
    if (lockUpdateTime) {
      const sentCommit = await commitDocUpdateWithPrecondition({
        docPath: deliveryDocPath,
        idToken: input.idToken,
        expectedUpdateTime: lockUpdateTime,
        fields: {
          status: { stringValue: 'sent' },
          providerMessageId: { stringValue: data.id.slice(0, 160) },
          lastError: { stringValue: '' },
        },
        serverTimestampFields: ['sentAt', 'updatedAt'],
      });
      if (!sentCommit.ok) {
        console.error('Welcome email sent via Resend but failed to update Firestore status:', {
          uid: input.uid,
          providerMessageId: data.id,
          firestoreStatus: sentCommit.status,
        });
      }
    }

    return { status: 'sent', providerMessageId: data.id };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'Unexpected Resend delivery error.';
    console.error('Unexpected error sending welcome email via Resend:', {
      uid: input.uid,
      message: errMessage,
    });
    await markFailed(errMessage);
    return {
      status: 'failed',
      retryable: true,
      error: 'Welcome email delivery failed. It will be retried safely.',
    };
  }
}
