import type { CorpusDoc } from './corpus.ts';
import type { ChatUsage } from './report-types.ts';
import {
  SYSTEM_PROMPT,
  TRIAGE_PROMPT,
  buildDetailUserPrompt,
  buildTriageUserPrompt,
  buildUserPrompt,
  normalizeNotas,
  parseCorreccion,
  parseTriage,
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
  mode?: 'single' | 'two-phase';
  triageCandidates?: number;
  truncated?: boolean;
  /** Caracteres de razonamiento interno del intento que produjo la corrección. */
  reasoningChars?: number;
};

export type AuditMode = 'auto' | 'single' | 'two-phase';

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
  if (burnedOnReasoning && input.currentEffort !== 'minimal') {
    return {
      reasoningEffort: 'minimal',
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
    'correr con SUBQ_REASONING_EFFORT=minimal, o procesar un subconjunto más chico. Qué no ayuda: ' +
    'subir SUBQ_MAX_TOKENS por encima de 32k, porque el modelo se detiene igual a los 32k tokens de salida.'
  );
}

function describeFailure(
  error: string | undefined,
  finishReason: string | null,
  contentLength: number,
  reasoningChars: number,
): string {
  const base = error ?? 'salida no parseable';
  return `${base} (finish_reason: ${finishReason ?? 'none'}, ${contentLength} chars, ${reasoningChars} reasoning chars)`;
}

type Corpus = {
  text: string;
  docs: CorreccionMeta['docs'];
  chars: number;
  approxTokens: number;
};

type Deps = {
  started: number;
  instruction?: string;
  reasoningEffort?: string;
};

/**
 * Corre la corrección sobre un corpus ya armado.
 *
 * `auto` (default): un intento compacto de una pasada; si el modelo quema el
 * presupuesto razonando, cambia a dos fases (triaje barato y después detalle
 * acotado) en lugar de repetir el mismo pedido.
 */
export async function runAula(
  corpus: Corpus,
  docs: CorpusDoc[],
  options: { instruction?: string; maxAttempts?: number; mode?: AuditMode } = {},
): Promise<CorreccionOutcome> {
  const started = Date.now();
  const mode = options.mode ?? 'auto';
  // Esfuerzos más altos queman el presupuesto de salida de 32k en razonamiento
  // interno y pueden devolver cero contenido (medido 2026-12-16/17). Minimal
  // es el default en todo el flujo; override con SUBQ_REASONING_EFFORT.
  const reasoningEffort = process.env.SUBQ_REASONING_EFFORT || 'minimal';
  const deps: Deps = {
    started,
    ...(options.instruction ? { instruction: options.instruction } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };

  if (mode === 'two-phase') {
    return runTwoPhase(corpus, docs, deps);
  }

  const single = await runSinglePass(
    corpus,
    docs,
    deps,
    mode === 'auto' ? 1 : (options.maxAttempts ?? 2),
  );
  if (single.ok || mode === 'single') return single;

  if (/finish_reason: length/.test(single.error)) {
    const two = await runTwoPhase(corpus, docs, deps);
    if (two.ok) return two;
    return {
      ok: false,
      error: `${single.error} | dos fases también fallaron: ${two.error}`,
      raw: two.raw || single.raw,
      attempts: single.attempts + two.attempts,
    };
  }
  return single;
}

async function runSinglePass(
  corpus: Corpus,
  docs: CorpusDoc[],
  deps: Deps,
  maxAttempts: number,
): Promise<CorreccionOutcome> {
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(corpus.text, deps.instruction) },
  ];

  let lastRaw = '';
  let lastError = 'error desconocido';
  let usage: ChatUsage = null;
  let model = '';
  let attempts = 0;
  let reasoningEffort = deps.reasoningEffort;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    // maxTokens is left to chat(): SUBQ_MAX_TOKENS (default 32k).
    const result = await chat(messages, {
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
          elapsedMs: Date.now() - deps.started,
          attempts,
          citationCheck: checked.stats,
          gradeAdjustments: normalized.ajustes,
          mode: 'single',
          reasoningChars: result.reasoningChars,
          ...(parsed.truncated ? { truncated: true } : {}),
        },
      };
    }

    lastRaw = result.content;
    lastError = describeFailure(
      parsed.error,
      result.finishReason,
      result.content.length,
      result.reasoningChars,
    );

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

/**
 * Dos fases: una lista corta de triaje (salida mínima, esfuerzo bajo) y una
 * pasada de detalle que corrige todas las entregas verificando esos
 * candidatos. Cada fase manda el paquete completo, así que el mecanismo de
 * contexto largo no cambia, y cada fase tiene un reintento breve si la
 * respuesta vuelve vacía o no parseable.
 */
async function runTwoPhase(
  corpus: Corpus,
  docs: CorpusDoc[],
  deps: Deps,
): Promise<CorreccionOutcome> {
  const effort = deps.reasoningEffort ?? 'minimal';
  let attempts = 0;

  /* Fase 1: triaje. Salida mínima; un reintento breve si falla. */
  const triageMessages: ChatMessage[] = [
    { role: 'system', content: TRIAGE_PROMPT },
    { role: 'user', content: buildTriageUserPrompt(corpus.text, deps.instruction) },
  ];

  let triage = await chat(triageMessages, { reasoningEffort: effort });
  attempts += 1;
  let parsedTriage = parseTriage(triage.content);
  if ((parsedTriage.candidates ?? []).length === 0) {
    triage = await chat(
      [
        ...triageMessages,
        { role: 'assistant', content: triage.content || '(vacío)' },
        {
          role: 'user',
          content:
            'Tu respuesta anterior fue vacía o no era JSON válido. Respondé SOLO con el objeto ' +
            'JSON: máximo 8 candidatos, una línea corta cada uno, sin razonar en la respuesta.',
        },
      ],
      { reasoningEffort: effort },
    );
    attempts += 1;
    parsedTriage = parseTriage(triage.content);
  }

  const candidates = parsedTriage.candidates ?? [];
  if (candidates.length === 0) {
    return {
      ok: false,
      error: explainFailure(
        describeFailure(
          parsedTriage.error ?? 'El triaje no devolvió candidatos.',
          triage.finishReason,
          triage.content.length,
          triage.reasoningChars,
        ),
      ),
      raw: triage.content,
      attempts,
    };
  }

  /* Fase 2: detalle. Corrige las entregas; un reintento breve si falla. */
  const detailMessages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildDetailUserPrompt(corpus.text, candidates, deps.instruction),
    },
  ];

  let detail = await chat(detailMessages, { reasoningEffort: effort });
  attempts += 1;
  let parsed = parseCorreccion(detail.content);
  if (!parsed.correccion) {
    detail = await chat(
      [
        ...detailMessages,
        { role: 'assistant', content: detail.content || '(vacío)' },
        {
          role: 'user',
          content:
            'Tu respuesta anterior fue vacía o no era JSON válido. Corregí solo las entregas ' +
            'de los candidatos más fuertes (máximo 5) y respondé SOLO con el objeto JSON del ' +
            'esquema, en textos de una oración.',
        },
      ],
      { reasoningEffort: effort },
    );
    attempts += 1;
    parsed = parseCorreccion(detail.content);
  }

  if (!parsed.correccion) {
    return {
      ok: false,
      error: explainFailure(
        describeFailure(
          parsed.error,
          detail.finishReason,
          detail.content.length,
          detail.reasoningChars,
        ),
      ),
      raw: detail.content,
      attempts,
    };
  }

  const normalized = normalizeNotas(parsed.correccion);
  const checked = verifyCitations(normalized.correccion, docs);
  return {
    ok: true,
    correccion: checked.correccion,
    meta: {
      model: detail.model,
      docs: corpus.docs,
      chars: corpus.chars,
      approxInputTokens: corpus.approxTokens,
      usage: detail.usage,
      elapsedMs: Date.now() - deps.started,
      attempts,
      citationCheck: checked.stats,
      gradeAdjustments: normalized.ajustes,
      mode: 'two-phase',
      triageCandidates: candidates.length,
      reasoningChars: detail.reasoningChars,
      ...(parsed.truncated ? { truncated: true } : {}),
    },
  };
}
