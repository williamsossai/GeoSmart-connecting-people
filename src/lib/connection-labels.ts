import type { ConnectionLabelType } from '../types.ts';

export const CONNECTION_LABEL_OPTIONS: Array<{
  id: ConnectionLabelType;
  label: string;
}> = [
  { id: 'friend', label: 'Friend' },
  { id: 'colleague', label: 'Colleague' },
  { id: 'neighbour', label: 'Neighbour' },
  { id: 'other', label: 'Other' },
];

export function formatConnectionLabel(label: ConnectionLabelType | null | undefined): string {
  switch (label) {
    case 'friend':
      return 'Friend';
    case 'colleague':
      return 'Colleague';
    case 'neighbour':
      return 'Neighbour';
    case 'other':
      return 'Other';
    default:
      return '';
  }
}

export function sanitizeConnectionLabel(raw: unknown): ConnectionLabelType | null {
  if (raw === 'friend' || raw === 'colleague' || raw === 'neighbour' || raw === 'other') {
    return raw;
  }
  return null;
}
