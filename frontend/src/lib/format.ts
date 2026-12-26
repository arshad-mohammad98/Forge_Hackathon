/** Shared pluralization helper for natural singular/plural UI copy. */

export function pluralWord(
  count: number,
  singular: string,
  plural?: string,
): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

export function pluralCount(
  count: number,
  singular: string,
  plural?: string,
): string {
  return `${count} ${pluralWord(count, singular, plural)}`;
}
