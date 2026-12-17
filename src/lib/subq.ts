/**
 * Thin client for the SubQ API (OpenAI-compatible), streaming by default so a
 * long generation never sits on an idle connection.
 * The API key is only read from the environment; it is never logged or stored.
 */

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type ChatOptions = {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Omitted from the request when neither this nor SUBQ_REASONING_EFFORT is set. */
  reasoningEffort?: string;
};

import type { ChatUsage } from './report-types.ts';

export type { ChatUsage };

export type ChatResult = {
  content: string;
  model: string;
  finishReason: string | null;
  reasoningChars: number;
  usage: ChatUsage;
};

const DEFAULT_BASE_URL = 'https://api.subq.ai/v1';
const DEFAULT_MODEL = 'subq-savant-1.4';

export function subqConfig() {
  return {
    baseUrl: process.env.SUBQ_BASE_URL ?? DEFAULT_BASE_URL,
    model: process.env.SUBQ_MODEL ?? DEFAULT_MODEL,
    hasKey: Boolean(process.env.SUBQ_API_KEY),
  };
}

export async function chat(
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatResult> {
  const apiKey = process.env.SUBQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      'SUBQ_API_KEY is not set. Export it before starting the server or the CLI.',
    );
  }

  const { baseUrl, model } = subqConfig();
  const maxTokens =
    options.maxTokens ?? (Number(process.env.SUBQ_MAX_TOKENS) || 32_000);
  const reasoningEffort =
    options.reasoningEffort ?? process.env.SUBQ_REASONING_EFFORT;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 900_000,
  );

  try {
    const response = await fetchStreaming(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          // Savant currently only accepts temperature 1, so we omit it by default.
          ...(options.temperature !== undefined
            ? { temperature: options.temperature }
            : {}),
          max_tokens: maxTokens,
          ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
          stream: true,
        }),
        signal: controller.signal,
      },
      baseUrl,
    );

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 800);
      throw new Error(`SubQ API error ${response.status}: ${detail}`);
    }
    if (!response.body) {
      throw new Error('The SubQ API returned no response body.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let reasoningChars = 0;
    let finishReason: string | null = null;
    let resolvedModel = model;
    let usage: ChatUsage = null;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(payload);
        } catch {
          continue;
        }
        if (typeof chunk.model === 'string') resolvedModel = chunk.model;
        if (chunk.usage && typeof chunk.usage === 'object') {
          const rawUsage = chunk.usage as Record<string, unknown>;
          const promptTokens = Number(rawUsage.prompt_tokens);
          const completionTokens = Number(rawUsage.completion_tokens);
          usage = {
            ...(Number.isFinite(promptTokens) && promptTokens > 0
              ? { promptTokens }
              : {}),
            ...(Number.isFinite(completionTokens) && completionTokens > 0
              ? { completionTokens }
              : {}),
          };
        }
        const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
        const choice = choices[0] as Record<string, unknown> | undefined;
        if (!choice) continue;
        if (typeof choice.finish_reason === 'string') {
          finishReason = choice.finish_reason;
        }
        const delta = choice.delta as Record<string, unknown> | undefined;
        if (delta) {
          if (typeof delta.content === 'string') content += delta.content;
          if (typeof delta.reasoning === 'string') {
            reasoningChars += delta.reasoning.length;
          }
        }
      }
    }

    return { content, model: resolvedModel, finishReason, reasoningChars, usage };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStreaming(
  url: string,
  init: RequestInit,
  baseUrl: string,
): Promise<Response> {
  const attempts = 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
    }
  }
  const cause =
    lastError instanceof Error
      ? (lastError as Error & { cause?: unknown }).cause
      : undefined;
  const detail =
    cause instanceof Error
      ? `${cause.message}${
          (cause as Error & { code?: string }).code
            ? ` [${(cause as Error & { code?: string }).code}]`
            : ''
        }`
      : cause
        ? String(cause)
        : '';
  throw new Error(
    `Network error calling the SubQ API at ${baseUrl}: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }${detail ? ` (${detail})` : ''}`,
  );
}
