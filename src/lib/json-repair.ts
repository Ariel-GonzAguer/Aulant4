/**
 * Salvages a truncated JSON object: keeps the complete prefix and closes the
 * open structures, so a cut-off model answer still yields the findings that
 * were fully written. Returns null when nothing parseable can be recovered.
 */

type Scan = {
  stack: string[];
  inString: boolean;
  /** Index right after each closed `}`/`]`, with the stack at that point. */
  boundaries: { end: number; stack: string[] }[];
};

function scan(text: string): Scan {
  const stack: string[] = [];
  const boundaries: Scan['boundaries'] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      stack.push(char);
    } else if (char === '}' || char === ']') {
      stack.pop();
      boundaries.push({ end: i + 1, stack: [...stack] });
    }
  }
  return { stack, inString, boundaries };
}

function closers(stack: string[]): string {
  let out = '';
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    out += stack[i] === '{' ? '}' : ']';
  }
  return out;
}

export function repairTruncatedJson(raw: string): unknown | null {
  const start = raw.indexOf('{');
  if (start === -1) return null;
  const text = raw.slice(start);
  const { boundaries } = scan(text);

  // Try the latest complete element first, then walk backwards.
  for (let i = boundaries.length - 1; i >= 0; i -= 1) {
    const boundary = boundaries[i];
    if (!boundary) continue;
    const candidate = text.slice(0, boundary.end) + closers(boundary.stack);
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }
  return null;
}
