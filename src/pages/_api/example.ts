import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Serves the real saved run committed under docs/, for the demo and the videos. */
export const GET = async (): Promise<Response> => {
  try {
    const raw = await readFile(join(process.cwd(), 'docs', 'example-correccion.json'), 'utf8');
    return new Response(raw, {
      headers: { 'content-type': 'application/json' },
    });
  } catch {
    return Response.json({ error: 'Example report not found.' }, { status: 404 });
  }
};
