import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ExtractedDocument {
  text: string;
  format: string;
  extractor: string;
  warnings: string[];
}

export const SUPPORTED_KB_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.json',
  '.csv',
  '.tsv',
  '.html',
  '.htm',
  '.pdf',
]);

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function extractHtmlText(raw: string): string {
  const stripped = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractCsvText(raw: string, delimiter: ',' | '\t'): string {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const splitRow = (row: string): string[] => {
    if (delimiter === '\t') return row.split('\t').map((c) => c.trim());
    const cols: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const headers = splitRow(lines[0]);
  if (lines.length === 1) return headers.join(' | ');

  const out: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    const pairs = headers
      .map((h, idx) => `${h}: ${cells[idx] ?? ''}`)
      .filter((p) => !p.endsWith(': '));
    out.push(`Row ${i}: ${pairs.join(' · ')}`);
  }
  return out.join('\n');
}

function extractJsonText(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return raw;
  }
}

/**
 * Lightweight zero-dependency fallback PDF text extractor for uncompressed PDF text operators
 * (`(...) Tj` and `[...] TJ`). Rejects unreadable scanned/compressed binary PDFs cleanly instead
 * of polluting the Knowledge Base with binary garbage.
 */
function extractPdfLiteralFallback(buffer: Buffer): string {
  const latin = buffer.toString('latin1');
  if (!latin.startsWith('%PDF-')) {
    throw new Error('Invalid PDF header (missing %PDF- signature)');
  }

  const parts: string[] = [];
  const tjMatches = latin.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
  for (const m of tjMatches) {
    parts.push(
      m[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\'),
    );
  }

  const arrayMatches = latin.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
  for (const m of arrayMatches) {
    const inner = m[1];
    for (const s of inner.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
      parts.push(
        s[1]
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\'),
      );
    }
  }

  const text = parts.join(' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 10) {
    throw new Error(
      'PDF contains compressed streams or scanned images with no extractable literal text. ' +
        'Install poppler (`pdftotext`) locally for full compressed PDF extraction.',
    );
  }
  return text;
}

async function extractPdfFile(filePath: string, buffer?: Buffer): Promise<ExtractedDocument> {
  // Cascade 1: system `pdftotext` (poppler) when available locally
  if (!buffer) {
    try {
      const { stdout } = await execFileAsync('pdftotext', ['-layout', filePath, '-'], {
        maxBuffer: 20 * 1024 * 1024,
      });
      const text = stdout.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (text.length >= 10) {
        return { text, format: 'pdf', extractor: 'pdftotext', warnings: [] };
      }
    } catch {
      // pdftotext unavailable or failed -> fall through to native TS extractor
    }
  }

  const rawBuf = buffer ?? (await fs.readFile(filePath));
  const text = extractPdfLiteralFallback(rawBuf);
  return {
    text,
    format: 'pdf',
    extractor: 'native-ts-pdf-literal',
    warnings: ['Extracted via lightweight native PDF text fallback (install pdftotext for FlateDecode/complex PDFs).'],
  };
}

export async function extractDocumentFromBuffer(
  filename: string,
  buffer: Buffer,
): Promise<ExtractedDocument> {
  const ext = path.extname(filename).toLowerCase();
  if (!SUPPORTED_KB_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported document extension "${ext}" for "${filename}"`);
  }

  if (ext === '.pdf') {
    return extractPdfFile(filename, buffer);
  }

  const raw = buffer.toString('utf8');
  if (ext === '.html' || ext === '.htm') {
    return { text: extractHtmlText(raw), format: 'html', extractor: 'native-html', warnings: [] };
  }
  if (ext === '.csv') {
    return { text: extractCsvText(raw, ','), format: 'csv', extractor: 'native-csv', warnings: [] };
  }
  if (ext === '.tsv') {
    return { text: extractCsvText(raw, '\t'), format: 'tsv', extractor: 'native-tsv', warnings: [] };
  }
  if (ext === '.json') {
    return { text: extractJsonText(raw), format: 'json', extractor: 'native-json', warnings: [] };
  }
  return {
    text: raw,
    format: ext === '.md' ? 'markdown' : 'text',
    extractor: 'native-utf8',
    warnings: [],
  };
}

export async function extractDocumentFromFile(filePath: string): Promise<ExtractedDocument> {
  const ext = path.extname(filePath).toLowerCase();
  if (!SUPPORTED_KB_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported document extension "${ext}" for "${filePath}"`);
  }
  if (ext === '.pdf') {
    return extractPdfFile(filePath);
  }
  const buffer = await fs.readFile(filePath);
  return extractDocumentFromBuffer(filePath, buffer);
}
