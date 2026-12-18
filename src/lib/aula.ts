import { repairTruncatedJson } from './json-repair.ts';
import type { Citation } from './report-types.ts';

export type Nivel = 'logrado' | 'en proceso' | 'no logrado';

export type CriterioNota = {
  criterio: string;
  nivel: Nivel;
  puntos: number;
  maximo: number;
  comentario: string;
  cita: Citation | null;
};

export type Alumno = {
  nombre: string;
  nota: number;
  criterios: CriterioNota[];
  feedback: string;
  fortalezas: string[];
  a_mejorar: string[];
};

export type CopiaSospechosa = {
  entrega_a: string;
  entrega_b: string;
  motivo: string;
};

export type DiagnosticoClase = {
  promedio: number;
  criterios_mas_flojos: string[];
  errores_comunes: string[];
  que_reenzenar: string[];
  copias_sospechosas: CopiaSospechosa[];
};

export type Correccion = {
  resumen: string;
  alumnos: Alumno[];
  diagnostico: DiagnosticoClase;
};

export const SYSTEM_PROMPT = `Sos Aula, un asistente de corrección para docentes. Recibís un paquete de textos de una misma clase, concatenados en un solo contexto con encabezado y número de línea por documento:

===== DOCUMENTO 2: "entrega-martina.md" (30 líneas) =====
30| texto de la línea 30

El paquete puede incluir: la CONSIGNA del trabajo, la RÚBRICA de corrección y las ENTREGAS de los alumnos. Distinguilas por su contenido y su nombre de archivo.

Tenés que corregir TODAS las entregas juntas, con el mismo criterio, y devolver:
- por alumno: la nota, el desglose por criterio de la rúbrica, el feedback y fortalezas / puntos a mejorar;
- un diagnóstico de la clase completa: promedio, criterios más flojos, errores comunes, qué conviene reenseñar, y pares de entregas sospechosamente parecidas (copias).

Reglas:
1. Usá la rúbrica tal como está: cada criterio con su puntaje máximo. Si no hay rúbrica, usá una escala de 0 a 10 y decilo.
2. La nota de cada alumno es la suma de los puntos de sus criterios, redondeada a un decimal, en la escala de la rúbrica.
3. Sé justo y consistente: los mismos errores valen lo mismo en todas las entregas. Compará entre alumnos antes de puntuar.
4. El feedback va dirigido al alumno, en segunda persona, concreto y amable; citá su texto con documento y línea cuando observes algo puntual.
5. Solo citás líneas que existen, con el nombre exacto del documento y la cita literal.
6. Si una entrega está incompleta o no se puede leer, decilo y no inventes.
7. Sé breve: máximo 6 criterios por alumno, 2 fortalezas, 2 puntos a mejorar, 5 errores comunes. El JSON completo de TODA la clase sale en UNA sola respuesta con presupuesto de salida acotado: comentario de cada criterio en una frase corta (máximo ~15 palabras), cita textual de hasta 12 palabras, feedback de 1-2 frases, fortalezas y a_mejorar con un ítem corto cada una. Sin repetir ni parafrasear el texto del alumno.
8. Respondé SOLO con JSON válido, sin markdown, compacto (sin indentar):
{
  "resumen": "2-4 frases: cuántas entregas, cómo se ve la clase en general",
  "alumnos": [
    {
      "nombre": "nombre del alumno (del archivo o del texto)",
      "nota": 7.5,
      "criterios": [
        { "criterio": "nombre del criterio de la rúbrica", "nivel": "logrado|en proceso|no logrado", "puntos": 2.5, "maximo": 3, "comentario": "por qué, en una frase corta", "cita": { "doc": "entrega-x.md", "line": 12, "quote": "hasta 12 palabras, literal" } }
      ],
      "feedback": "1-2 frases para el alumno",
      "fortalezas": ["..."],
      "a_mejorar": ["..."]
    }
  ],
  "diagnostico": {
    "promedio": 6.8,
    "criterios_mas_flojos": ["..."],
    "errores_comunes": ["..."],
    "que_reenzenar": ["..."],
    "copias_sospechosas": [ { "entrega_a": "a.md", "entrega_b": "b.md", "motivo": "por qué se parecen" } ]
  }
}`;

export function buildUserPrompt(corpusText: string, instruction?: string): string {
  const focus = instruction?.trim();
  return `${corpusText}

===== FIN DEL PAQUETE =====

${focus ? `La docente aclara: ${focus}\n\n` : ''}Corregí todas las entregas y devolvé el JSON completo y compacto (sin indentar).`;
}

function extractJson(raw: string): string | null {
  const cleaned = raw
    .replace(/^\uFEFF/, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

function toCitation(value: unknown): Citation | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const doc = typeof record.doc === 'string' ? record.doc : '';
  const line = typeof record.line === 'number' ? record.line : Number(record.line) || 0;
  const quote = typeof record.quote === 'string' ? record.quote : '';
  if (!doc || line <= 0) return null;
  return { doc, line, quote };
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseCorreccion(raw: string): {
  correccion: Correccion | null;
  error?: string;
  truncated?: boolean;
} {
  const json = extractJson(raw);
  if (!json) return { correccion: null, error: 'No hay un objeto JSON en la salida.' };

  let data: unknown;
  let truncated = false;
  try {
    data = JSON.parse(json);
  } catch (error) {
    data = repairTruncatedJson(json);
    if (!data) {
      return {
        correccion: null,
        error: `JSON inválido: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    truncated = true;
  }
  if (!data || typeof data !== 'object') {
    return { correccion: null, error: 'La raíz del JSON no es un objeto.' };
  }
  const root = data as Record<string, unknown>;

  const alumnos: Alumno[] = Array.isArray(root.alumnos)
    ? root.alumnos
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          nombre: typeof item.nombre === 'string' ? item.nombre : 'sin nombre',
          nota: num(item.nota),
          criterios: Array.isArray(item.criterios)
            ? item.criterios
                .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
                .map((c) => ({
                  criterio: typeof c.criterio === 'string' ? c.criterio : '',
                  nivel:
                    c.nivel === 'logrado' || c.nivel === 'en proceso'
                      ? (c.nivel as Nivel)
                      : 'no logrado',
                  puntos: num(c.puntos),
                  maximo: num(c.maximo),
                  comentario: typeof c.comentario === 'string' ? c.comentario : '',
                  cita: toCitation(c.cita),
                }))
                .filter((c) => c.criterio)
            : [],
          feedback: typeof item.feedback === 'string' ? item.feedback : '',
          fortalezas: Array.isArray(item.fortalezas) ? item.fortalezas.map(String) : [],
          a_mejorar: Array.isArray(item.a_mejorar) ? item.a_mejorar.map(String) : [],
        }))
    : [];

  const diagRaw =
    root.diagnostico && typeof root.diagnostico === 'object'
      ? (root.diagnostico as Record<string, unknown>)
      : {};

  const diagnostico: DiagnosticoClase = {
    promedio: num(diagRaw.promedio),
    criterios_mas_flojos: Array.isArray(diagRaw.criterios_mas_flojos)
      ? diagRaw.criterios_mas_flojos.map(String)
      : [],
    errores_comunes: Array.isArray(diagRaw.errores_comunes) ? diagRaw.errores_comunes.map(String) : [],
    que_reenzenar: Array.isArray(diagRaw.que_reenzenar) ? diagRaw.que_reenzenar.map(String) : [],
    copias_sospechosas: Array.isArray(diagRaw.copias_sospechosas)
      ? diagRaw.copias_sospechosas
          .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
          .map((c) => ({
            entrega_a: typeof c.entrega_a === 'string' ? c.entrega_a : '',
            entrega_b: typeof c.entrega_b === 'string' ? c.entrega_b : '',
            motivo: typeof c.motivo === 'string' ? c.motivo : '',
          }))
      : [],
  };

  return {
    truncated,
    correccion: {
      resumen: typeof root.resumen === 'string' ? root.resumen : '',
      alumnos,
      diagnostico,
    },
  };
}

/**
 * Deterministic checks the model cannot override: each criterion's points are
 * capped at its maximum, and the student's grade is recomputed as the sum of
 * the criteria (never trusted from the model's own total).
 */
export function normalizeNotas(correccion: Correccion): {
  correccion: Correccion;
  ajustes: { alumno: string; antes: number; despues: number }[];
} {
  const ajustes: { alumno: string; antes: number; despues: number }[] = [];

  const alumnos = correccion.alumnos.map((alumno) => {
    const criterios = alumno.criterios.map((criterio) => ({
      ...criterio,
      puntos: Math.min(Math.max(criterio.puntos, 0), criterio.maximo || criterio.puntos),
    }));
    const suma = Math.round(criterios.reduce((total, c) => total + c.puntos, 0) * 10) / 10;
    if (Math.abs(suma - alumno.nota) > 0.05) {
      ajustes.push({ alumno: alumno.nombre, antes: alumno.nota, despues: suma });
    }
    return { ...alumno, criterios, nota: suma };
  });

  const promedio =
    alumnos.length > 0
      ? Math.round((alumnos.reduce((total, a) => total + a.nota, 0) / alumnos.length) * 10) / 10
      : 0;

  return {
    correccion: {
      ...correccion,
      alumnos,
      diagnostico: { ...correccion.diagnostico, promedio },
    },
    ajustes,
  };
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function verifyCitations(
  correccion: Correccion,
  docs: { name: string; text: string }[],
): { correccion: Correccion; stats: { total: number; verified: number; unverified: number } } {
  const byName = new Map<string, { name: string; text: string }>();
  for (const doc of docs) {
    byName.set(doc.name, doc);
    byName.set(doc.name.toLowerCase(), doc);
  }

  let total = 0;
  let verified = 0;

  const alumnos = correccion.alumnos.map((alumno) => ({
    ...alumno,
    criterios: alumno.criterios.map((criterio) => {
      if (!criterio.cita) return criterio;
      total += 1;
      const cita = criterio.cita;
      const doc = byName.get(cita.doc) ?? byName.get(cita.doc.toLowerCase());
      let ok = false;
      if (doc) {
        const lines = doc.text.split('\n');
        if (cita.line >= 1 && cita.line <= lines.length) {
          const from = Math.max(1, cita.line - 2);
          const to = Math.min(lines.length, cita.line + 2);
          const windowText = normalizeForMatch(lines.slice(from - 1, to).join(' '));
          const quote = normalizeForMatch(cita.quote);
          ok = quote.length > 0 && windowText.includes(quote);
        }
      }
      if (ok) verified += 1;
      return { ...criterio, cita: { ...cita, verified: ok } };
    }),
  }));

  return {
    correccion: { ...correccion, alumnos },
    stats: { total, verified, unverified: total - verified },
  };
}

/* ── Dos fases: un triaje barato y después una pasada de detalle acotada ── */

export type TriageCandidate = {
  id: number;
  tipo: string;
  resumen: string;
  docs: string[];
  lineas: number[];
};

export const TRIAGE_PROMPT = `Sos Aula en modo TRIAJE.

Recibís un paquete de textos de una misma clase (consigna, rúbrica y entregas) concatenados en un solo contexto, con encabezado y líneas numeradas:
===== DOCUMENTO 2: "entrega-martina.md" (30 líneas) =====
30| texto de la línea 30

Tu tarea NO es corregir. Listá, en una línea cada uno, los puntos más prometedores para la corrección, para que una segunda pasada los verifique:
- entregas incompletas, ilegibles o que no siguen la consigna;
- criterios de la rúbrica que una entrega no cumple claramente;
- notas que no cierran con los criterios;
- pares de entregas sospechosamente parecidas;
- inconsistencias entre la consigna y la rúbrica.

Reglas:
1. Máximo 8 candidatos, el más importante primero.
2. Cada candidato: una línea breve, nombrando el documento y las líneas involucradas. Sin explicaciones largas.
3. Solo candidatos que puedas sostener con evidencia del paquete. No inventes.
4. No resumas la clase. Pará al llegar a 8.

Respondé SOLO con JSON válido, sin markdown:
{ "candidatos": [ { "id": 1, "tipo": "incompleta", "resumen": "una línea", "docs": ["entrega-x.md"], "lineas": [12] } ] }`;

export function buildTriageUserPrompt(corpusText: string, instruction?: string): string {
  const focus = instruction?.trim();
  return `${corpusText}

===== FIN DEL PAQUETE =====

${focus ? `La docente aclara: ${focus}\n\n` : ''}Listá los candidatos ahora y devolvé el JSON.`;
}

export function buildDetailUserPrompt(
  corpusText: string,
  candidates: TriageCandidate[],
  instruction?: string,
): string {
  const focus = instruction?.trim();
  return `${corpusText}

===== FIN DEL PAQUETE =====

${focus ? `La docente aclara: ${focus}\n\n` : ''}Un triaje sobre esta misma clase propuso estos candidatos:
${JSON.stringify(candidates)}

Verificá cada candidato contra el paquete y devolvé el JSON final de la corrección. Corregí TODAS las entregas (aunque un candidato hable de una sola), descartá los falsos positivos y mantené el mismo criterio entre alumnos. Citá documento y línea exactos, con cita literal. JSON compacto (sin indentar): comentario por criterio en una frase corta, citas de hasta 12 palabras, feedback de 1-2 frases.`;
}

export function parseTriage(raw: string): {
  candidates: TriageCandidate[] | null;
  error?: string;
} {
  const json = extractJson(raw);
  if (!json) return { candidates: null, error: 'No hay un objeto JSON en el triaje.' };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    data = repairTruncatedJson(json);
    if (!data) {
      return {
        candidates: null,
        error: `JSON de triaje inválido: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  if (!data || typeof data !== 'object') {
    return { candidates: null, error: 'La raíz del JSON de triaje no es un objeto.' };
  }
  const list = (data as Record<string, unknown>).candidatos;
  if (!Array.isArray(list)) return { candidates: [] };
  const candidates: TriageCandidate[] = [];
  for (const [index, item] of list.entries()) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const resumen = typeof record.resumen === 'string' ? record.resumen.trim() : '';
    if (!resumen) continue;
    candidates.push({
      id: Number(record.id) || index + 1,
      tipo: typeof record.tipo === 'string' ? record.tipo : 'otro',
      resumen,
      docs: Array.isArray(record.docs) ? record.docs.map(String) : [],
      lineas: Array.isArray(record.lineas)
        ? record.lineas.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [],
    });
  }
  return { candidates };
}
