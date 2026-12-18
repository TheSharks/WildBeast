/** Normalize case and trailing dots without backtracking on malformed hosts. */
export function normalizeHostname(host: string): string {
  const normalized = host.toLowerCase()
  let end = normalized.length
  while (end > 0 && normalized[end - 1] === '.') {
    end--
  }
  return normalized.slice(0, end)
}
