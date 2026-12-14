const ISO_YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoYmd(value: string | null | undefined): boolean {
  if (!value) return false;
  const match = ISO_YMD_REGEX.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const nowYear = new Date().getUTCFullYear();
  if (year < 1850 || year > nowYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function calculateAgeYearsFromYmd(
  birthYmd: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!birthYmd || !isValidIsoYmd(birthYmd)) return null;
  const match = ISO_YMD_REGEX.exec(birthYmd.trim());
  if (!match) return null;
  const birthYear = Number(match[1]);
  const birthMonth = Number(match[2]);
  const birthDay = Number(match[3]);

  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  const nowDay = now.getUTCDate();

  let age = nowYear - birthYear;
  if (nowMonth < birthMonth || (nowMonth === birthMonth && nowDay < birthDay)) {
    age -= 1;
  }
  if (age < 0) return -1;
  return age;
}

export function isUnder18Ymd(
  birthYmd: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const age = calculateAgeYearsFromYmd(birthYmd, now);
  return age !== null && age >= 0 && age < 18;
}

export function isAtLeast18Ymd(
  birthYmd: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const age = calculateAgeYearsFromYmd(birthYmd, now);
  return age !== null && age >= 18;
}

export function getEighteenthBirthdayDate(birthYmd: string): Date | null {
  if (!isValidIsoYmd(birthYmd)) return null;
  const match = ISO_YMD_REGEX.exec(birthYmd.trim());
  if (!match) return null;
  const birthYear = Number(match[1]);
  const birthMonth = Number(match[2]);
  const birthDay = Number(match[3]);
  return new Date(Date.UTC(birthYear + 18, birthMonth - 1, birthDay, 0, 0, 0, 0));
}

export function formatEighteenthBirthdayFriendly(birthYmd: string): string {
  const d = getEighteenthBirthdayDate(birthYmd);
  if (!d) return '';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
