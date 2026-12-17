import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const SAMPLE_DIR = join(process.cwd(), 'samples', 'clase');

export const GET = async (): Promise<Response> => {
  try {
    const entries = await readdir(SAMPLE_DIR);
    const files = [];
    for (const name of entries.sort()) {
      if (!name.endsWith('.md')) continue;
      const content = await readFile(join(SAMPLE_DIR, name), 'utf8');
      files.push({ name, content });
    }
    if (files.length === 0) {
      return Response.json({ error: 'Paquete de ejemplo no encontrado.' }, { status: 404 });
    }
    return Response.json({ files });
  } catch {
    return Response.json({ error: 'Paquete de ejemplo no encontrado.' }, { status: 404 });
  }
};
