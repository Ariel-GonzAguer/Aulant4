/**
 * Corpus assembly: turns a set of documents into ONE context block with
 * per-document line numbers, so the model can cite exactly (doc, line).
 * No chunking, no retrieval: the whole corpus goes in a single request.
 */
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export type CorpusDoc = {
  name: string;
  text: string;
  lines: number;
};

export type Corpus = {
  docs: { name: string; lines: number; chars: number }[];
  text: string;
  chars: number;
  approxTokens: number;
};

/**
 * ~9M chars is ~2.25M tokens, comfortably inside Savant's 4M window while
 * leaving room for the report and the instruction.
 */
export const MAX_CORPUS_CHARS = 9_000_000;

/** Raw upload cap before parsing (PDFs are heavier than their text). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const TEXT_EXTENSIONS = [
  '.txt', '.md', '.markdown', '.mdx', '.csv', '.tsv', '.json', '.jsonl',
  '.xml', '.html', '.htm', '.log', '.yaml', '.yml', '.rst', '.tex', '.srt',
];

export function isPdf(name: string, mime = ''): boolean {
  return name.toLowerCase().endsWith('.pdf') || mime === 'application/pdf';
}

/** Modern Word documents only; the legacy binary .doc format is not supported. */
export function isDocx(name: string, mime = ''): boolean {
  return (
    name.toLowerCase().endsWith('.docx') ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function isSupportedText(name: string, mime = ''): boolean {
  if (isPdf(name, mime) || isDocx(name, mime)) return true;
  const lower = name.toLowerCase();
  if (TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext))) return true;
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml'
  );
}

export class CorpusTooLargeError extends Error {
  constructor(chars: number) {
    super(
      `Corpus is too large: ${chars.toLocaleString()} chars ` +
        `(~${Math.ceil(chars / 4).toLocaleString()} tokens). ` +
        `Limit is ${MAX_CORPUS_CHARS.toLocaleString()} chars (~2.25M tokens).`,
    );
    this.name = 'CorpusTooLargeError';
  }
}

export function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\u0000/g, '');
}

export function docFromText(name: string, text: string): CorpusDoc {
  const normalized = normalizeText(text);
  return {
    name,
    text: normalized,
    lines: normalized.split('\n').length,
  };
}

export async function readUploads(files: File[]): Promise<CorpusDoc[]> {
  const docs: CorpusDoc[] = [];
  for (const file of files) {
    let text: string;
    if (isPdf(file.name, file.type)) {
      const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
      const extracted = await extractText(pdf, { mergePages: true });
      text = extracted.text;
    } else if (isDocx(file.name, file.type)) {
      try {
        const { value } = await mammoth.extractRawText({
          buffer: Buffer.from(await file.arrayBuffer()),
        });
        text = value;
      } catch (error) {
        throw new Error(
          `Could not extract text from ${file.name}. Is it a valid .docx? ` +
            `Legacy binary .doc is not supported: re-save as .docx or PDF. ` +
            `(${error instanceof Error ? error.message : String(error)})`,
        );
      }
    } else {
      text = await file.text();
    }
    docs.push(docFromText(file.name || `document-${docs.length + 1}.txt`, text));
  }
  return docs;
}

export function assembleCorpus(docs: CorpusDoc[]): Corpus {
  if (docs.length === 0) throw new Error('No documents to assemble.');

  const parts: string[] = [];
  for (const [index, doc] of docs.entries()) {
    const header =
      `\n===== DOCUMENT ${index + 1}: "${doc.name}" ` +
      `(${doc.lines} lines) =====\n`;
    const numbered = doc.text
      .split('\n')
      .map((line, i) => `${i + 1}| ${line}`)
      .join('\n');
    parts.push(header + numbered);
  }

  const text = parts.join('\n');
  const chars = text.length;
  if (chars > MAX_CORPUS_CHARS) throw new CorpusTooLargeError(chars);

  return {
    docs: docs.map((doc) => ({
      name: doc.name,
      lines: doc.lines,
      chars: doc.text.length,
    })),
    text,
    chars,
    approxTokens: Math.ceil(chars / 4),
  };
}
