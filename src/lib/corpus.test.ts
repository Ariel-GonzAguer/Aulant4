import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { isDocx, isSupportedText, readUploads } from './corpus.ts';

describe('docx support', () => {
  it('accepts .docx and rejects the legacy binary .doc', () => {
    assert.equal(isDocx('informe.docx'), true);
    assert.equal(isDocx('informe.DOCX'), true);
    assert.equal(isDocx('informe.doc'), false);
    assert.equal(isSupportedText('informe.docx'), true);
    assert.equal(isSupportedText('informe.doc'), false);
  });

  it('extracts the text of a minimal .docx fixture', async () => {
    const bytes = await readFile(
      new URL('./fixtures/sample.docx', import.meta.url),
    );
    const docs = await readUploads([new File([bytes], 'sample.docx')]);
    assert.equal(docs.length, 1);
    assert.equal(docs[0]!.name, 'sample.docx');
    assert.match(docs[0]!.text, /paragraph two mentions DOCX extraction/);
  });
});
