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

interface NormalizedChunkOptions {
  readonly chunkSize: number;
  readonly overlap: number;
  readonly preserveWords: boolean;
  readonly trim: boolean;
}

interface LineSpan {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

interface BlockSpan {
  readonly start: number;
  readonly end: number;
}

const MARKDOWN_HEADING_REGEX = /^\s{0,3}#{1,6}(?:\s|$)/;
const MARKDOWN_FENCE_OPEN_REGEX = /^\s{0,3}(`{3,}|~{3,})/;
const CODE_TOP_LEVEL_DECLARATION_REGEX =
  /^(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const|let|var|def|fn|pub|struct|impl|trait|module|namespace)\b/;
const CODE_DECORATOR_OR_COMMENT_REGEX = /^(?:@|\/\/|\/\*|\*|\*\/|#)/;

function normalizeChunkOptions(options: ChunkTextOptions, fnName: string): NormalizedChunkOptions {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlap = options.overlap ?? Math.min(DEFAULT_OVERLAP, Math.max(0, chunkSize - 1));
  const preserveWords = options.preserveWords ?? true;
  const trim = options.trim ?? true;

  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new RangeError(`${fnName}: "chunkSize" must be a positive finite number.`);
  }
  if (!Number.isFinite(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new RangeError(`${fnName}: "overlap" must be >= 0 and strictly less than "chunkSize".`);
  }

  return {
    chunkSize: Math.floor(chunkSize),
    overlap: Math.floor(overlap),
    preserveWords,
    trim,
  };
}

function splitLinesWithOffsets(text: string): LineSpan[] {
  const lines: LineSpan[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      const end = i > start && text[i - 1] === '\r' ? i - 1 : i;
      lines.push({ text: text.slice(start, end), start, end });
      start = i + 1;
    }
  }
  if (start <= text.length) {
    const end =
      text.length > start && text[text.length - 1] === '\r' ? text.length - 1 : text.length;
    lines.push({ text: text.slice(start, end), start, end });
  }
  return lines;
}

function emitSpanChunk(
  text: string,
  spanStart: number,
  spanEnd: number,
  trim: boolean,
  chunks: TextChunk[],
): void {
  const raw = text.slice(spanStart, spanEnd);
  const content = trim ? raw.trim() : raw;
  if (content.length === 0) {
    return;
  }
  const leadingTrim = trim ? raw.length - raw.trimStart().length : 0;
  const chunkStart = spanStart + leadingTrim;
  chunks.push({
    index: chunks.length,
    content,
    start: chunkStart,
    end: chunkStart + content.length,
  });
}

function packBlockSpans(
  text: string,
  blocks: readonly BlockSpan[],
  opts: NormalizedChunkOptions,
  chunks: TextChunk[],
): void {
  let groupStart = -1;
  let groupEnd = -1;

  const flushGroup = (): void => {
    if (groupStart !== -1 && groupEnd > groupStart) {
      emitSpanChunk(text, groupStart, groupEnd, opts.trim, chunks);
    }
    groupStart = -1;
    groupEnd = -1;
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const rawBlock = text.slice(block.start, block.end);
    const trimmedBlock = opts.trim ? rawBlock.trim() : rawBlock;
    if (trimmedBlock.length === 0) {
      continue;
    }

    if (trimmedBlock.length > opts.chunkSize) {
      flushGroup();
      sliceWindowedChunks(
        rawBlock,
        block.start,
        opts.chunkSize,
        opts.overlap,
        opts.preserveWords,
        opts.trim,
        chunks,
      );
      continue;
    }

    if (groupStart === -1) {
      groupStart = block.start;
      groupEnd = block.end;
      continue;
    }

    const candidateRaw = text.slice(groupStart, block.end);
    const candidateLen = opts.trim ? candidateRaw.trim().length : candidateRaw.length;
    if (candidateLen <= opts.chunkSize) {
      groupEnd = block.end;
    } else {
      flushGroup();
      groupStart = block.start;
      groupEnd = block.end;
    }
  }

  flushGroup();
}

function isClosingFence(lineText: string, fenceChar: string, fenceLen: number): boolean {
  const trimmed = lineText.trim();
  if (trimmed.length < fenceLen) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== fenceChar) {
      return false;
    }
  }
  return true;
}

/**
 * Splits Markdown text into structure-aware chunks that preserve heading boundaries,
 * paragraph boundaries, and fenced code blocks (```` ``` ```` / `~~~`) without breaking
 * mid-block when sections fit within `chunkSize`.
 */
export function chunkMarkdown(
  text: string,
  options: Omit<ChunkTextOptions, 'mode'> = {},
): readonly TextChunk[] {
  const opts = normalizeChunkOptions(options, 'chunkMarkdown');
  if (text.length === 0 || (opts.trim && text.trim().length === 0)) {
    return [];
  }

  const lines = splitLinesWithOffsets(text);
  const sections: BlockSpan[][] = [];
  let currentSection: BlockSpan[] = [];
  let activeBlockStart = -1;
  let activeBlockEnd = -1;
  let fenceChar: string | null = null;
  let fenceLen = 0;

  const flushBlock = (): void => {
    if (activeBlockStart !== -1 && activeBlockEnd > activeBlockStart) {
      currentSection.push({ start: activeBlockStart, end: activeBlockEnd });
    }
    activeBlockStart = -1;
    activeBlockEnd = -1;
  };

  const flushSection = (): void => {
    flushBlock();
    if (currentSection.length > 0) {
      sections.push(currentSection);
      currentSection = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (fenceChar !== null) {
      activeBlockEnd = line.end;
      if (isClosingFence(line.text, fenceChar, fenceLen)) {
        fenceChar = null;
        fenceLen = 0;
        flushBlock();
      }
      continue;
    }

    const fenceMatch = MARKDOWN_FENCE_OPEN_REGEX.exec(line.text);
    if (fenceMatch) {
      flushBlock();
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      activeBlockStart = line.start;
      activeBlockEnd = line.end;
      continue;
    }

    if (MARKDOWN_HEADING_REGEX.test(line.text)) {
      flushSection();
      currentSection.push({ start: line.start, end: line.end });
      continue;
    }

    if (line.text.trim().length === 0) {
      flushBlock();
      continue;
    }

    if (activeBlockStart === -1) {
      activeBlockStart = line.start;
    }
    activeBlockEnd = line.end;
  }

  flushSection();

  const chunks: TextChunk[] = [];
  for (let i = 0; i < sections.length; i += 1) {
    packBlockSpans(text, sections[i], opts, chunks);
  }
  return chunks;
}

function updateCodeState(
  lineText: string,
  state: { braceDepth: number; inBlockComment: boolean },
): void {
  let quote: string | null = null;
  for (let i = 0; i < lineText.length; i += 1) {
    const ch = lineText[i];
    const next = i + 1 < lineText.length ? lineText[i + 1] : '';

    if (state.inBlockComment) {
      if (ch === '*' && next === '/') {
        state.inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (quote !== null) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      break;
    }
    if (ch === '/' && next === '*') {
      state.inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      state.braceDepth += 1;
    } else if (ch === '}') {
      state.braceDepth = Math.max(0, state.braceDepth - 1);
    }
  }
}

/**
 * Splits source code into structure-aware chunks that respect top-level declarations,
 * leading comments/decorators, blank lines, and brace/block boundaries without breaking
 * mid-block when declarations fit within `chunkSize`.
 */
export function chunkCode(
  text: string,
  options: Omit<ChunkTextOptions, 'mode'> = {},
): readonly TextChunk[] {
  const opts = normalizeChunkOptions(options, 'chunkCode');
  if (text.length === 0 || (opts.trim && text.trim().length === 0)) {
    return [];
  }

  const lines = splitLinesWithOffsets(text);
  const blocks: BlockSpan[] = [];
  const state = { braceDepth: 0, inBlockComment: false };
  let blockStart = -1;
  let blockEnd = -1;
  let blockHasCode = false;

  const flushBlock = (): void => {
    if (blockStart !== -1 && blockEnd > blockStart) {
      blocks.push({ start: blockStart, end: blockEnd });
    }
    blockStart = -1;
    blockEnd = -1;
    blockHasCode = false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.text.trim();
    const atTopLevel = state.braceDepth === 0 && !state.inBlockComment;

    if (atTopLevel && trimmed.length === 0) {
      flushBlock();
      continue;
    }

    if (atTopLevel && blockHasCode && CODE_TOP_LEVEL_DECLARATION_REGEX.test(trimmed)) {
      flushBlock();
    }

    if (blockStart === -1) {
      blockStart = line.start;
    }
    blockEnd = line.end;

    if (trimmed.length > 0 && !CODE_DECORATOR_OR_COMMENT_REGEX.test(trimmed)) {
      blockHasCode = true;
    }

    updateCodeState(line.text, state);
  }

  flushBlock();

  const chunks: TextChunk[] = [];
  packBlockSpans(text, blocks, opts, chunks);
  return chunks;
}

/**
 * Deterministically splits text into overlapping character-bounded chunks suitable
 * for embedding and vector indexing.
 *
 * Set `mode: 'markdown'` or `mode: 'code'` for structure-aware splitting that preserves
 * headings, fenced code blocks, and code declarations.
 */
export function chunkText(text: string, options: ChunkTextOptions = {}): readonly TextChunk[] {
  if (options.mode === 'markdown') {
    return chunkMarkdown(text, options);
  }
  if (options.mode === 'code') {
    return chunkCode(text, options);
  }

  const opts = normalizeChunkOptions(options, 'chunkText');
  const { chunkSize: normalizedChunkSize, overlap: normalizedOverlap, preserveWords, trim } = opts;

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
