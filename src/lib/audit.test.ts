import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainFailure, planRetry } from './audit.ts';

describe('planRetry', () => {
  it('baja el esfuerzo de razonamiento cuando se quemó el presupuesto', () => {
    const plan = planRetry({ finishReason: 'length', contentLength: 0 });
    assert.equal(plan.reasoningEffort, 'minimal');
    assert.match(plan.extraInstruction, /breve/);
  });

  it('no lo baja dos veces', () => {
    const plan = planRetry({
      finishReason: 'length',
      contentLength: 0,
      currentEffort: 'minimal',
    });
    assert.equal(plan.reasoningEffort, undefined);
  });

  it('mantiene la configuración si el fallo fue de parseo', () => {
    const plan = planRetry({ finishReason: 'stop', contentLength: 1200 });
    assert.equal(plan.reasoningEffort, undefined);
    assert.match(plan.extraInstruction, /SOLO con el objeto JSON/);
  });
});

describe('explainFailure', () => {
  it('agrega consejo accionable para un fallo por longitud', () => {
    const text = explainFailure(
      'No pude corregir. (finish_reason: length, 0 chars, 149982 reasoning chars)',
    );
    assert.match(text, /SUBQ_REASONING_EFFORT=minimal/);
    assert.match(text, /32k/);
  });

  it('deja pasar otros errores', () => {
    assert.equal(explainFailure('Error de red'), 'Error de red');
  });
});
