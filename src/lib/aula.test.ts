import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { docFromText } from './corpus.ts';
import { normalizeNotas, parseCorreccion, parseTriage, verifyCitations } from './aula.ts';

const VALID = JSON.stringify({
  resumen: 'Tres entregas, nivel desparejo.',
  alumnos: [
    {
      nombre: 'Martina',
      nota: 9,
      criterios: [
        { criterio: 'Tesis', nivel: 'logrado', puntos: 3, maximo: 3, comentario: 'ok', cita: { doc: 'm.md', line: 1, quote: 'El celular debería permitirse' } },
        { criterio: 'Evidencia', nivel: 'en proceso', puntos: 2.5, maximo: 3, comentario: 'ok' },
      ],
      feedback: 'Buen trabajo.',
      fortalezas: ['Tesis clara'],
      a_mejorar: ['Citar mejor'],
    },
  ],
  diagnostico: {
    promedio: 9,
    criterios_mas_flojos: ['Evidencia'],
    errores_comunes: ['Sin fuente'],
    que_reenzenar: ['Citar'],
    copias_sospechosas: [],
  },
});

describe('parseCorreccion', () => {
  it('parses a full correction', () => {
    const { correccion, error } = parseCorreccion(VALID);
    assert.equal(error, undefined);
    assert.equal(correccion?.alumnos[0]?.nombre, 'Martina');
    assert.equal(correccion?.alumnos[0]?.criterios.length, 2);
  });

  it('recovers a truncated correction', () => {
    const cut = VALID.slice(0, VALID.indexOf('"puntos":2.5') + 4);
    const { correccion, truncated } = parseCorreccion(cut);
    assert.equal(truncated, true);
    assert.equal(correccion?.alumnos[0]?.criterios.length, 1);
  });

  it('rejects prose without JSON', () => {
    const { correccion } = parseCorreccion('No pude corregir.');
    assert.equal(correccion, null);
  });
});

describe('normalizeNotas', () => {
  it('caps points at the maximum and recomputes the grade from the criteria', () => {
    const { correccion } = parseCorreccion(VALID);
    assert.ok(correccion);
    const normalized = normalizeNotas(correccion);
    const alumno = normalized.correccion.alumnos[0];
    assert.equal(alumno?.nota, 5.5); // 3 + 2.5, not the model's 9
    assert.equal(normalized.ajustes.length, 1);
    assert.equal(normalized.correccion.diagnostico.promedio, 5.5);
  });

  it('clamps a criterion over its maximum', () => {
    const raw = JSON.stringify({
      resumen: '',
      alumnos: [
        {
          nombre: 'A',
          nota: 0,
          criterios: [{ criterio: 'Tesis', nivel: 'logrado', puntos: 9, maximo: 3 }],
          feedback: '',
          fortalezas: [],
          a_mejorar: [],
        },
      ],
      diagnostico: {},
    });
    const { correccion } = parseCorreccion(raw);
    assert.ok(correccion);
    const normalized = normalizeNotas(correccion);
    assert.equal(normalized.correccion.alumnos[0]?.criterios[0]?.puntos, 3);
    assert.equal(normalized.correccion.alumnos[0]?.nota, 3);
  });
});

describe('verifyCitations', () => {
  it('verifies and flags citations', () => {
    const { correccion } = parseCorreccion(VALID);
    assert.ok(correccion);
    const docs = [
      docFromText('m.md', 'El celular debería permitirse en clase.\nOtra línea.'),
    ];
    const checked = verifyCitations(correccion, docs);
    assert.equal(checked.stats.total, 1);
    assert.equal(checked.stats.verified, 1);
  });
});

describe('parseTriage', () => {
  it('parsea candidatos y descarta los vacíos', () => {
    const raw = JSON.stringify({
      candidatos: [
        { id: 1, tipo: 'incompleta', resumen: 'falta cierre', docs: ['e.md'], lineas: [3] },
        { id: 2, resumen: '' },
      ],
    });
    const { candidates, error } = parseTriage(raw);
    assert.equal(error, undefined);
    assert.equal(candidates?.length, 1);
  });

  it('recupera una lista truncada', () => {
    const raw = '{"candidatos":[{"id":1,"resumen":"a"},{"id":2,"resumen":"b';
    const { candidates } = parseTriage(raw);
    assert.equal(candidates?.length, 1);
  });

  it('rechaza prosa', () => {
    const { candidates, error } = parseTriage('sin candidatos');
    assert.equal(candidates, null);
    assert.ok(error);
  });
});
