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

export type RetryPlan = {
  reasoningEffort?: string;
  extraInstruction: string;
};

/**
 * Decide cómo cambia el siguiente intento respecto del fallido. Cuando el
 * modelo quemó todo el presupuesto razonando y no emitió nada, repetir el mismo
 * pedido solo pierde otra corrida larga: se baja el esfuerzo y se pide menos.
 */
export function planRetry(input: {
  finishReason: string | null;
  contentLength: number;
  currentEffort?: string;
}): RetryPlan {
  const burnedOnReasoning =
    input.finishReason === 'length' && input.contentLength === 0;
  if (burnedOnReasoning && input.currentEffort !== 'low') {
    return {
      reasoningEffort: 'low',
      extraInstruction:
        'El intento anterior agotó todo el presupuesto de salida en razonamiento interno. ' +
        'Esta vez sé breve: máximo 10 ítems por lista, textos cortos, y respondé solo con el objeto JSON.',
    };
  }
  return {
    extraInstruction:
      'Tu respuesta anterior fue vacía o no era JSON válido. Respondé de nuevo SOLO con el objeto JSON ' +
      'del esquema pedido, sin markdown ni comentarios.',
  };
}

/** Texto accionable para el fallo más común: el presupuesto de razonamiento. */
export function explainFailure(error: string): string {
  if (!/finish_reason: length/.test(error)) return error;
  return (
    `${error}\n` +
    'El modelo gastó todo el presupuesto de salida antes de escribir la corrección. Qué ayuda: ' +
    'correr con SUBQ_REASONING_EFFORT=low, o procesar un subconjunto más chico. Qué no ayuda: ' +
    'subir SUBQ_MAX_TOKENS por encima de 32k, porque el modelo se detiene igual a los 32k tokens de salida.'
  );
}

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
  let reasoningEffort: string | undefined =
    process.env.SUBQ_REASONING_EFFORT || undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    const result = await chat(messages, {
      maxTokens: 32_000,
      ...(reasoningEffort ? { reasoningEffort } : {}),
    });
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
    lastError = `${parsed.error ?? 'salida no parseable'} (finish_reason: ${
      result.finishReason ?? 'none'
    }, ${result.content.length} chars, ${result.reasoningChars} reasoning chars)`;

    if (attempt < maxAttempts) {
      const plan = planRetry({
        finishReason: result.finishReason,
        contentLength: result.content.length,
        ...(reasoningEffort ? { currentEffort: reasoningEffort } : {}),
      });
      if (plan.reasoningEffort) reasoningEffort = plan.reasoningEffort;
      messages.push({ role: 'assistant', content: result.content || '(vacío)' });
      messages.push({ role: 'user', content: plan.extraInstruction });
    }
  }

  return { ok: false, error: explainFailure(lastError), raw: lastRaw, attempts };
}
