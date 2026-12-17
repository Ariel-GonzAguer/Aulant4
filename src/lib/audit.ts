import type { CorpusDoc } from './corpus.ts';
import type { ChatUsage } from './report-types.ts';
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  normalizeNotas,
  parseCorreccion,
  verifyCitations,
  type Correccion,
} from './aula.ts';
import { chat, type ChatMessage } from './subq.ts';

export type CorreccionMeta = {
  model: string;
  docs: { name: string; lines: number; chars: number }[];
  chars: number;
  approxInputTokens: number;
  usage: ChatUsage;
  elapsedMs: number;
  attempts: number;
  citationCheck: { total: number; verified: number; unverified: number };
  gradeAdjustments: { alumno: string; antes: number; despues: number }[];
  truncated?: boolean;
};

export type CorreccionOutcome =
  | { ok: true; correccion: Correccion; meta: CorreccionMeta }
  | { ok: false; error: string; raw: string; attempts: number };

export async function runAula(
  corpus: { text: string; docs: CorreccionMeta['docs']; chars: number; approxTokens: number },
  docs: CorpusDoc[],
  options: { instruction?: string; maxAttempts?: number } = {},
): Promise<CorreccionOutcome> {
  const started = Date.now();
  const maxAttempts = options.maxAttempts ?? 2;
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(corpus.text, options.instruction) },
  ];

  let lastRaw = '';
  let lastError = 'error desconocido';
  let usage: ChatUsage = null;
  let model = '';
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    const result = await chat(messages, { maxTokens: 32_000 });
    model = result.model;
    usage = result.usage;

    const parsed = parseCorreccion(result.content);
    if (parsed.correccion) {
      const normalized = normalizeNotas(parsed.correccion);
      const checked = verifyCitations(normalized.correccion, docs);
      return {
        ok: true,
        correccion: checked.correccion,
        meta: {
          model,
          docs: corpus.docs,
          chars: corpus.chars,
          approxInputTokens: corpus.approxTokens,
          usage,
          elapsedMs: Date.now() - started,
          attempts,
          citationCheck: checked.stats,
          gradeAdjustments: normalized.ajustes,
          ...(parsed.truncated ? { truncated: true } : {}),
        },
      };
    }

    lastRaw = result.content;
    lastError = `${parsed.error ?? 'salida no parseable'} (finish_reason: ${result.finishReason ?? 'none'}, ${result.content.length} chars)`;

    messages.push({ role: 'assistant', content: result.content || '(vacío)' });
    messages.push({
      role: 'user',
      content:
        'Tu respuesta anterior fue vacía o no era JSON válido. Respondé de nuevo SOLO con el objeto JSON del esquema pedido, sin markdown ni comentarios.',
    });
  }

  return { ok: false, error: lastError, raw: lastRaw, attempts };
}
