#!/usr/bin/env node
/**
 * Aula CLI: corrige una clase sin la web.
 *
 * Uso:
 *   SUBQ_API_KEY=... node scripts/audit.ts samples/clase
 *   node scripts/audit.ts consigna.md rubrica.md entregas/ --focus "solo 4to año" --out out
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { runAula } from '../src/lib/audit.ts';
import { assembleCorpus, docFromText, isSupportedText } from '../src/lib/corpus.ts';
import { subqConfig } from '../src/lib/subq.ts';

type Options = { paths: string[]; focus: string; out: string; twoPhase: boolean };

function parseArgs(argv: string[]): Options {
  const paths: string[] = [];
  let focus = '';
  let out = 'out';
  let twoPhase = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--focus') {
      focus = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--two-phase') {
      twoPhase = true;
    } else if (arg === '--out') {
      out = argv[i + 1] ?? 'out';
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Uso: node scripts/audit.ts <carpeta-o-archivos...> [--focus "..."] [--out dir]');
      process.exit(0);
    } else {
      paths.push(arg);
    }
  }
  if (paths.length === 0) {
    console.error('Uso: node scripts/audit.ts <carpeta-o-archivos...> [--focus "..."] [--out dir]');
    process.exit(1);
  }
  return { paths, focus, out, twoPhase };
}

async function collectFiles(target: string): Promise<string[]> {
  const absolute = resolve(target);
  const entries = await readdir(absolute, { withFileTypes: true }).catch(() => null);
  if (!entries) return [absolute];
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(absolute, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      files.push(...(await collectFiles(full)));
    } else if (isSupportedText(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = subqConfig();
  if (!config.hasKey) {
    console.error('Falta SUBQ_API_KEY. Exportala primero: export SUBQ_API_KEY=...');
    process.exit(1);
  }

  const files: string[] = [];
  for (const target of options.paths) files.push(...(await collectFiles(target)));
  if (files.length === 0) {
    console.error('No se encontraron documentos de texto.');
    process.exit(1);
  }

  const docs = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    docs.push(docFromText(basename(file), text));
  }

  const corpus = assembleCorpus(docs);
  console.log(
    `Clase: ${docs.length} documentos, ${corpus.chars.toLocaleString()} caracteres, ~${corpus.approxTokens.toLocaleString()} tokens`,
  );
  console.log(`Modelo: ${config.model}`);

  const outcome = await runAula(corpus, docs, {
    ...(options.focus ? { instruction: options.focus } : {}),
    ...(options.twoPhase ? { mode: 'two-phase' as const } : {}),
  });

  if (!outcome.ok) {
    console.error(`No pude leer la corrección tras ${outcome.attempts} intento(s): ${outcome.error}`);
    console.error(outcome.raw.slice(0, 2000));
    process.exitCode = 2;
    return;
  }

  const { correccion, meta } = outcome;
  await mkdir(options.out, { recursive: true });
  await writeFile(
    join(options.out, 'correccion.json'),
    JSON.stringify({ correccion, meta }, null, 2),
  );

  const lines: string[] = [];
  lines.push('# Aula · corrección de la clase', '');
  lines.push(`Promedio: ${correccion.diagnostico.promedio}`);
  lines.push(`Citas verificadas: ${meta.citationCheck.verified}/${meta.citationCheck.total}`);
  if (meta.truncated) lines.push('Aviso: la respuesta del modelo se cortó; el informe es parcial.');
  lines.push('', '## Resumen', '', correccion.resumen, '');
  for (const alumno of correccion.alumnos) {
    lines.push(`## ${alumno.nombre} · nota ${alumno.nota}`, '');
    lines.push(alumno.feedback, '');
    for (const criterio of alumno.criterios) {
      const mark = criterio.cita?.verified ? '✓' : criterio.cita ? '⚠' : '·';
      lines.push(
        `- ${mark} ${criterio.criterio}: ${criterio.puntos}/${criterio.maximo} (${criterio.nivel})`,
      );
      if (criterio.cita) {
        lines.push(`  ${criterio.cita.doc}:${criterio.cita.line} — "${criterio.cita.quote}"`);
      }
    }
    lines.push('');
    if (alumno.fortalezas.length > 0) lines.push(`Fortalezas: ${alumno.fortalezas.join(' · ')}`);
    if (alumno.a_mejorar.length > 0) lines.push(`A mejorar: ${alumno.a_mejorar.join(' · ')}`);
    lines.push('');
  }
  lines.push('## Diagnóstico de la clase', '');
  lines.push(`Promedio: ${correccion.diagnostico.promedio}`);
  lines.push(`Criterios más flojos: ${correccion.diagnostico.criterios_mas_flojos.join(' · ')}`);
  for (const error of correccion.diagnostico.errores_comunes) lines.push(`- Error común: ${error}`);
  for (const tema of correccion.diagnostico.que_reenzenar) lines.push(`- Reenseñar: ${tema}`);
  for (const copia of correccion.diagnostico.copias_sospechosas) {
    lines.push(`- Posible copia: ${copia.entrega_a} y ${copia.entrega_b} (${copia.motivo})`);
  }
  await writeFile(join(options.out, 'correccion.md'), lines.join('\n'));

  console.log('');
  console.log(`Listo en ${(meta.elapsedMs / 1000).toFixed(1)}s. Promedio: ${correccion.diagnostico.promedio}`);
  for (const alumno of correccion.alumnos) console.log(`  ${alumno.nombre}: ${alumno.nota}`);
  if (meta.gradeAdjustments.length > 0) {
    console.log('Notas recalculadas por suma de criterios:');
    for (const ajuste of meta.gradeAdjustments) {
      console.log(`  ${ajuste.alumno}: ${ajuste.antes} -> ${ajuste.despues}`);
    }
  }
  console.log(`Citas: ${meta.citationCheck.verified}/${meta.citationCheck.total} verificadas.`);
  console.log(`Guardé ${options.out}/correccion.md y ${options.out}/correccion.json`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
