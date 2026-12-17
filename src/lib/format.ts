export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

export function severityRank(severity: string): number {
  return severity === 'high' ? 0 : severity === 'medium' ? 1 : 2;
}

export function docCode(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  const words = stem.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0]!.slice(0, 3) + words[1]!.slice(0, 3)).toUpperCase();
  }
  return stem.slice(0, 6).toUpperCase();
}
