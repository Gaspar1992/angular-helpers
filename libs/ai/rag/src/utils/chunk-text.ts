import type { ChunkTextOptions, TextChunk } from '../rag.types';

const DEFAULT_CHUNK_SIZE = 500;
const DEFAULT_OVERLAP = 50;

function findWordBoundary(text: string, start: number, maxEnd: number): number {
  const window = text.slice(start, maxEnd);
  const lastWhitespace = window.search(/\s[^\s]*$/);
  if (lastWhitespace > 0) {
    return start + lastWhitespace;
  }
  return maxEnd;
}

function sliceWindowedChunks(
  text: string,
  baseOffset: number,
  chunkSize: number,
  overlap: number,
  preserveWords: boolean,
  trim: boolean,
  chunks: TextChunk[],
): void {
  let start = 0;
  const length = text.length;

  while (start < length) {
    let end = Math.min(start + chunkSize, length);
    if (end < length && preserveWords) {
      end = findWordBoundary(text, start, end);
    }

    const rawSlice = text.slice(start, end);
    const content = trim ? rawSlice.trim() : rawSlice;
    if (content.length > 0) {
      const leadingTrim = trim ? rawSlice.length - rawSlice.trimStart().length : 0;
      const chunkStart = baseOffset + start + leadingTrim;
      chunks.push({
        index: chunks.length,
        content,
        start: chunkStart,
        end: chunkStart + content.length,
      });
    }

    if (end >= length) {
      break;
    }

    const step = Math.max(1, end - start - overlap);
    let nextStart = start + step;
    if (preserveWords && nextStart < length && /\s/.test(text[nextStart])) {
      while (nextStart < length && /\s/.test(text[nextStart])) {
        nextStart += 1;
      }
    }
    start = nextStart > start ? nextStart : end;
  }
}

/**
 * Deterministically splits text into overlapping character-bounded chunks suitable
 * for embedding and vector indexing.
 */
export function chunkText(text: string, options: ChunkTextOptions = {}): readonly TextChunk[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlap = options.overlap ?? Math.min(DEFAULT_OVERLAP, Math.max(0, chunkSize - 1));
  const preserveWords = options.preserveWords ?? true;
  const trim = options.trim ?? true;

  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new RangeError('chunkText: "chunkSize" must be a positive finite number.');
  }
  if (!Number.isFinite(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new RangeError('chunkText: "overlap" must be >= 0 and strictly less than "chunkSize".');
  }

  const normalizedChunkSize = Math.floor(chunkSize);
  const normalizedOverlap = Math.floor(overlap);

  if (text.length === 0 || (trim && text.trim().length === 0)) {
    return [];
  }

  if (options.separator !== undefined) {
    const chunks: TextChunk[] = [];
    const regex =
      typeof options.separator === 'string'
        ? new RegExp(options.separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
        : new RegExp(
            options.separator.source,
            options.separator.flags.includes('g')
              ? options.separator.flags
              : `${options.separator.flags}g`,
          );

    let lastIndex = 0;
    let match: RegExpExecArray | null;
    const segments: Array<{ readonly text: string; readonly offset: number }> = [];

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ text: text.slice(lastIndex, match.index), offset: lastIndex });
      }
      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      segments.push({ text: text.slice(lastIndex), offset: lastIndex });
    }

    for (const segment of segments) {
      if (trim && segment.text.trim().length === 0) {
        continue;
      }
      sliceWindowedChunks(
        segment.text,
        segment.offset,
        normalizedChunkSize,
        normalizedOverlap,
        preserveWords,
        trim,
        chunks,
      );
    }
    return chunks;
  }

  const chunks: TextChunk[] = [];
  sliceWindowedChunks(text, 0, normalizedChunkSize, normalizedOverlap, preserveWords, trim, chunks);
  return chunks;
}
