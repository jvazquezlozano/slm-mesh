import { createHash } from 'node:crypto';
import type { ChunkingOptions, DocumentChunk } from './types.ts';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function foldDiacritics(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Sanitizes natural-language Spanish/English queries into safe FTS5 MATCH tokens.
 * Prevents syntax errors from quotes, colons, hyphens, or boolean keywords.
 */
export function buildSafeFtsQuery(rawQuery: string): string {
  const cleaned = foldDiacritics(rawQuery.toLowerCase())
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim();
  if (!cleaned) return '';

  const stopwords = new Set([
    'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'en', 'y', 'o',
    'a', 'al', 'es', 'son', 'por', 'para', 'con', 'sin', 'que', 'se', 'su', 'sus',
    'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'is', 'are',
  ]);

  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !stopwords.has(t));
  const tokens = (meaningful.length > 0 ? meaningful : rawTokens).slice(0, 12);
  if (tokens.length === 0) return '';

  return tokens.map((t) => `"${t}"`).join(' OR ');
}

/**
 * Structure-aware Markdown/plain-text chunker preserving active headings and bounded overlap.
 */
export function chunkDocument(rawText: string, opts?: ChunkingOptions): DocumentChunk[] {
  const maxChars = Math.max(120, opts?.maxChars ?? 650);
  const overlapChars = Math.min(Math.floor(maxChars / 3), Math.max(0, opts?.overlapChars ?? 100));

  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const chunks: DocumentChunk[] = [];
  let currentHeading = 'General';
  let buffer = '';

  const flush = () => {
    const content = buffer.trim();
    if (!content) return;
    chunks.push({
      index: chunks.length,
      heading: currentHeading,
      content,
      sha256: sha256Hex(`${currentHeading}\n${content}`),
    });
  };

  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block) continue;

    const headingMatch = block.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch && !block.includes('\n')) {
      if (buffer.trim()) {
        flush();
        buffer = '';
      }
      currentHeading = headingMatch[1].trim();
      continue;
    }

    if (buffer && buffer.length + block.length + 2 > maxChars) {
      flush();
      const tail = overlapChars > 0 ? buffer.slice(-overlapChars).trim() : '';
      buffer = tail ? `${tail}\n\n${block}` : block;
    } else {
      buffer = buffer ? `${buffer}\n\n${block}` : block;
    }

    // Hard split oversized single paragraphs on sentence/whitespace boundaries
    while (buffer.length > maxChars) {
      let cut = buffer.lastIndexOf('. ', maxChars);
      if (cut < maxChars * 0.45) cut = buffer.lastIndexOf(' ', maxChars);
      if (cut < maxChars * 0.3) cut = maxChars;
      const head = buffer.slice(0, cut + 1).trim();
      const rest = buffer.slice(Math.max(0, cut + 1 - overlapChars)).trim();
      chunks.push({
        index: chunks.length,
        heading: currentHeading,
        content: head,
        sha256: sha256Hex(`${currentHeading}\n${head}`),
      });
      if (rest.length >= buffer.length) break;
      buffer = rest;
    }
  }

  flush();
  return chunks;
}
