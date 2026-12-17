import { runAula } from '../../lib/audit.ts';
import {
  CorpusTooLargeError,
  MAX_UPLOAD_BYTES,
  assembleCorpus,
  isSupportedText,
  readUploads,
} from '../../lib/corpus.ts';

export const POST = async (request: Request): Promise<Response> => {
  try {
    const form = await request.formData();
    const files = form
      .getAll('files')
      .filter((item): item is File => item instanceof File && item.size > 0);
    const instruction = String(form.get('instruction') ?? '').trim();

    if (files.length === 0) {
      return Response.json(
        { error: 'Adjuntá al menos un documento (consigna, rúbrica o entregas).' },
        { status: 400 },
      );
    }

    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > MAX_UPLOAD_BYTES) {
      return Response.json(
        {
          error: `The upload is too large (${(totalBytes / 1024 / 1024).toFixed(1)} MB). Limit: ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        },
        { status: 413 },
      );
    }

    const unsupported = files.filter(
      (file) => !isSupportedText(file.name, file.type),
    );
    if (unsupported.length > 0) {
      return Response.json(
        {
          error: `Tipo de archivo no soportado: ${unsupported
            .map((file) => file.name)
            .join(', ')}. Usá documentos de texto (txt, md, pdf, csv, json, xml, html, log, yaml...).`,
        },
        { status: 415 },
      );
    }

    const docs = await readUploads(files);
    const corpus = assembleCorpus(docs);
    const outcome = await runAula(corpus, docs, {
      ...(instruction ? { instruction } : {}),
    });

    if (!outcome.ok) {
      return Response.json(
        {
          error: `El modelo devolvió una corrección ilegible tras ${outcome.attempts} intento(s): ${outcome.error}`,
          raw: outcome.raw.slice(0, 4000),
        },
        { status: 502 },
      );
    }

    return Response.json({ correccion: outcome.correccion, meta: outcome.meta });
  } catch (error) {
    if (error instanceof CorpusTooLargeError) {
      return Response.json({ error: error.message }, { status: 413 });
    }
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: message }, { status: 500 });
  }
};
