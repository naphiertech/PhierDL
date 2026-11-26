export function parseHeaderLines(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const idx = trimmed.indexOf(":");
    if (idx <= 0) {
      throw new Error(`Invalid header line "${trimmed}". Use Key: Value format`);
    }
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!key || !value) {
      throw new Error(`Invalid header line "${trimmed}". Use Key: Value format`);
    }
    result[key] = value;
  }
  return result;
}
