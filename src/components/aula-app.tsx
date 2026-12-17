'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Alumno, Correccion, CriterioNota } from '../lib/aula';
import { formatBytes, pad } from '../lib/format';
import type { SampleFile } from '../lib/report-types';

type Meta = {
  model: string;
  docs: { name: string; lines: number; chars: number }[];
  approxInputTokens: number;
  elapsedMs: number;
  citationCheck: { total: number; verified: number; unverified: number };
  gradeAdjustments: { alumno: string; antes: number; despues: number }[];
  truncated?: boolean;
};

type CorreccionResponse = { correccion: Correccion; meta: Meta };

const NIVEL: Record<string, string> = {
  logrado: 'bg-good-soft text-good-ink',
  'en proceso': 'bg-caution-soft text-caution-ink',
  'no logrado': 'bg-pen-soft text-pen',
};

function Cita({ cita }: { cita: CriterioNota['cita'] }) {
  if (!cita) return null;
  return (
    <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
      <span className={cita.verified ? 'text-good-ink' : 'text-caution-ink'}>
        {cita.verified ? 'verificado' : 'sin verificar'}
      </span>
      <span className="font-mono text-[11px]">
        {cita.doc}:{cita.line}
      </span>
      {cita.quote && <span className="italic">“{cita.quote}”</span>}
    </p>
  );
}

function AlumnoCard({ alumno, index }: { alumno: Alumno; index: number }) {
  const [open, setOpen] = useState(index === 0);
  const total = alumno.criterios.reduce((sum, c) => sum + c.maximo, 0);
  return (
    <li className="rounded-lg border border-line bg-white">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-baseline justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex items-baseline gap-3">
          <span className="font-mono text-xs text-muted">{pad(index + 1, 2)}</span>
          <span className="text-base font-medium text-ink">{alumno.nombre}</span>
        </span>
        <span className="flex items-baseline gap-3">
          <span className="text-sm text-muted">
            {alumno.criterios.length} criterios
          </span>
          <span
            className={`rounded px-2 py-0.5 font-mono text-sm ${
              alumno.nota >= 6
                ? 'bg-good-soft text-good-ink'
                : 'bg-pen-soft text-pen'
            }`}
          >
            {alumno.nota}
            {total > 0 ? `/${total}` : ''}
          </span>
        </span>
      </button>
      {open && (
        <div className="border-t border-line px-4 py-4">
          {alumno.feedback && (
            <p className="text-sm leading-relaxed text-ink-soft">
              {alumno.feedback}
            </p>
          )}
          <ul className="mt-3 space-y-2">
            {alumno.criterios.map((criterio, i) => (
              <li key={i} className="rounded border border-line px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-ink">
                    {criterio.criterio}
                  </span>
                  <span className="flex items-baseline gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] ${
                        NIVEL[criterio.nivel] ?? 'bg-tray text-muted'
                      }`}
                    >
                      {criterio.nivel}
                    </span>
                    <span className="font-mono text-xs text-muted">
                      {criterio.puntos}/{criterio.maximo}
                    </span>
                  </span>
                </div>
                {criterio.comentario && (
                  <p className="mt-1 text-sm text-ink-soft">
                    {criterio.comentario}
                  </p>
                )}
                <Cita cita={criterio.cita} />
              </li>
            ))}
          </ul>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {alumno.fortalezas.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-good-ink">
                  Fortalezas
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm text-ink-soft">
                  {alumno.fortalezas.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {alumno.a_mejorar.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-pen">
                  A mejorar
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm text-ink-soft">
                  {alumno.a_mejorar.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function AulaApp({ hasKey, model }: { hasKey: boolean; model: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CorreccionResponse | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (!result) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    resultRef.current?.scrollIntoView({
      behavior: reduce ? 'auto' : 'smooth',
      block: 'start',
    });
  }, [result]);

  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('example')) return;
    fetch('/example')
      .then((response) => response.json())
      .then((data) => setResult(data as CorreccionResponse))
      .catch(() => undefined);
  }, []);

  const addFiles = useCallback((incoming: File[]) => {
    setFiles((current) => {
      const known = new Set(current.map((file) => `${file.name}:${file.size}`));
      return [
        ...current,
        ...incoming.filter((file) => !known.has(`${file.name}:${file.size}`)),
      ];
    });
    setError(null);
  }, []);

  const loadSample = async () => {
    setSampleLoading(true);
    setError(null);
    try {
      const response = await fetch('/sample');
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error ?? 'No disponible.');
      setFiles(
        (data.files as SampleFile[]).map(
          (file) =>
            new File([file.content], file.name, { type: 'text/markdown' }),
        ),
      );
      setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No disponible.');
    } finally {
      setSampleLoading(false);
    }
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (files.length === 0) {
      setError('Agregá al menos un documento.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);

    const body = new FormData();
    for (const file of files) body.append('files', file);
    body.append('instruction', note);

    try {
      const response = await fetch('/corregir', { method: 'POST', body });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error ?? `Falló el pedido (${response.status}).`);
      } else {
        setResult(data as CorreccionResponse);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de red.');
    } finally {
      setLoading(false);
    }
  };

  const download = (kind: 'json') => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `correccion-aula.${kind}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const alumnos = result?.correccion.alumnos ?? [];

  return (
    <div className="mt-8">
      <form onSubmit={onSubmit} className="space-y-6">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length > 0)
              addFiles(Array.from(event.dataTransfer.files));
          }}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={0}
          aria-label="Agregar documentos: arrastrá archivos o presioná Enter para elegirlos"
          className={[
            'cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
            dragging
              ? 'border-ink bg-tray'
              : 'border-line bg-tray hover:border-ink-soft',
          ].join(' ')}
        >
          <p className="text-xl font-medium text-ink sm:text-2xl">
            Soltá la clase acá
          </p>
          <p className="mt-2 text-sm text-muted">
            consigna, rúbrica y todas las entregas · txt · md · pdf · csv · json · xml
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              if (event.target.files) addFiles(Array.from(event.target.files));
              event.target.value = '';
            }}
          />
        </div>

        {files.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${index}`}
                className="flex items-center gap-3 px-4 py-2.5"
              >
                <span className="font-mono text-xs text-muted">
                  {pad(index + 1, 2)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-ink">
                  {file.name}
                </span>
                <span className="font-mono text-xs text-muted">
                  {formatBytes(file.size)}
                </span>
                <button
                  type="button"
                  onClick={() => setFiles((cur) => cur.filter((_, i) => i !== index))}
                  aria-label={`Quitar ${file.name}`}
                  className="rounded px-2 py-1 text-sm text-muted hover:bg-tray hover:text-ink"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <label className="block">
          <span className="text-sm font-medium text-ink">
            Aclaraciones para la corrección (opcional)
          </span>
          <input
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Por ejemplo: este es 4to año, la rúbrica vale sobre 10 y el criterio 3 no se evaluó"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading || !hasKey}
            className="rounded-lg bg-ink px-6 py-3 text-base font-medium text-paper transition hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? 'Corrigiendo la clase…' : 'Corregir la clase'}
          </button>
          <button
            type="button"
            onClick={loadSample}
            disabled={loading || sampleLoading}
            className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-ink-soft hover:border-ink-soft hover:text-ink disabled:opacity-40"
          >
            {sampleLoading ? 'Cargando…' : 'Probar con un ejemplo'}
          </button>
          <button
            type="button"
            onClick={() => {
              fetch('/example')
                .then((response) => response.json())
                .then((data) => setResult(data))
                .catch(() => undefined);
            }}
            disabled={loading}
            className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-ink-soft hover:border-ink-soft hover:text-ink disabled:opacity-40"
          >
            Ver ejemplo
          </button>
          {files.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setResult(null);
                setError(null);
              }}
              disabled={loading}
              className="px-2 py-3 text-sm text-muted hover:text-ink disabled:opacity-40"
            >
              Vaciar
            </button>
          )}
          <span className="ml-auto text-xs text-muted">
            {hasKey ? (
              <>
                Modelo: <span className="font-mono">{model}</span> ·{' '}
                {formatBytes(totalBytes)}
              </>
            ) : (
              <span className="text-pen">Falta la clave de SubQ en el servidor</span>
            )}
          </span>
        </div>

        {loading && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-ink-soft"
          >
            Leyendo consigna, rúbrica y todas las entregas juntas, con el mismo
            criterio… {elapsed}s
          </div>
        )}
      </form>

      {error && (
        <div className="mt-6 rounded-lg border border-pen/40 bg-pen-soft px-4 py-3">
          <p className="text-sm font-medium text-pen">No pude completarlo</p>
          <p className="mt-1 break-words text-sm text-ink-soft">{error}</p>
        </div>
      )}

      {result && (
        <div ref={resultRef} className="mt-10 scroll-mt-4 space-y-8">
          <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
              Resumen
            </h2>
            <p className="mt-2 text-lg leading-relaxed text-ink">
              {result.correccion.resumen || 'Sin resumen.'}
            </p>
            <p className="mt-3 text-xs text-muted">
              {alumnos.length} entregas · {result.meta.docs.length} documentos ·{' '}
              citas verificadas: {result.meta.citationCheck.verified}/
              {result.meta.citationCheck.total} ·{' '}
              {(result.meta.elapsedMs / 1000).toFixed(0)}s
              {result.meta.truncated && (
                <span className="text-caution-ink">
                  {' '}· corrección incompleta: la respuesta se cortó
                </span>
              )}
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-ink">Diagnóstico de la clase</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-[auto_1fr]">
              <div className="rounded-lg border border-line bg-white px-5 py-4 text-center">
                <p className="font-mono text-4xl text-ink">
                  {result.correccion.diagnostico.promedio}
                </p>
                <p className="mt-1 text-xs uppercase tracking-wide text-muted">
                  promedio
                </p>
              </div>
              <div className="rounded-lg border border-line bg-white px-4 py-3">
                {result.correccion.diagnostico.errores_comunes.length > 0 && (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">
                      Errores comunes
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-sm text-ink-soft">
                      {result.correccion.diagnostico.errores_comunes.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {result.correccion.diagnostico.que_reenzenar.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">
                      Qué reenseñar
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-sm text-ink-soft">
                      {result.correccion.diagnostico.que_reenzenar.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
            {result.correccion.diagnostico.copias_sospechosas.length > 0 && (
              <div className="mt-3 rounded-lg border border-pen/40 bg-pen-soft p-4">
                <p className="text-sm font-medium text-pen">
                  Entregas sospechosamente parecidas
                </p>
                <ul className="mt-1 space-y-1 text-sm text-ink-soft">
                  {result.correccion.diagnostico.copias_sospechosas.map((copia, i) => (
                    <li key={i}>
                      {copia.entrega_a} y {copia.entrega_b}: {copia.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.meta.gradeAdjustments.length > 0 && (
              <p className="mt-3 text-xs text-muted">
                Notas recalculadas como suma de criterios:{' '}
                {result.meta.gradeAdjustments
                  .map((ajuste) => `${ajuste.alumno} ${ajuste.antes} → ${ajuste.despues}`)
                  .join(' · ')}
              </p>
            )}
          </section>

          <section>
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-semibold text-ink">Entregas</h2>
              <button
                type="button"
                onClick={() => download('json')}
                className="rounded border border-line bg-white px-3 py-1 text-xs text-ink-soft hover:border-ink-soft hover:text-ink"
              >
                Descargar JSON
              </button>
            </div>
            <ul className="mt-3 space-y-2">
              {alumnos.map((alumno, index) => (
                <AlumnoCard key={index} alumno={alumno} index={index} />
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
