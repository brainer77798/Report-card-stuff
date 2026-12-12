/**
 * Keeps only letters, digits, spaces and a few punctuation marks so user search text cannot alter PostgREST filter
 * syntax (commas, parentheses and operators are removed).
 */
export function safeSearch(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/[^\p{L}\p{N}\s.\-']/gu, '')
    .trim()
    .slice(0, 60);
}
