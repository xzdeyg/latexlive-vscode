import { isEscaped, lineAt, protectedRegion, splitsList, type Span } from './markdown.ts';

export interface Formula {
  source: string;
  mode: 'inline' | 'block';
}

interface FormulaEdit extends Span {
  replacement?: string;
  caret: number;
}

const blockPositionError = '请在段落之间的空行插入，或改用行内模式。';

export function readFormula(text: string): Formula | undefined {
  const delimiter = text.startsWith('$$') ? '$$' : '$';
  if (!text.startsWith(delimiter) || !text.endsWith(delimiter) ||
      text.length <= 2 * delimiter.length || text.startsWith('$$$') || text.endsWith('$$$') ||
      isEscaped(text, text.length - delimiter.length)) {
    return;
  }

  const body = text.slice(delimiter.length, -delimiter.length);
  const source = delimiter === '$$' ? body.replace(/^\r?\n|\r?\n$/g, '') : body;
  if (!source.trim() || !canWrap(source, delimiter)) {
    return;
  }
  return { source, mode: delimiter === '$$' ? 'block' : 'inline' };
}

export function needsDisplayMode(source: string): boolean {
  return /^\s*\\begin\s*\{(?:(?:equation|align|alignat|gather)\*?|split|CD)\}/.test(source);
}

export function readPastedFormula(text: string): Formula | undefined {
  const source = text.trim();
  const markdown = readFormula(source);
  if (markdown) {
    return markdown;
  }
  const open = source.slice(0, 2);
  if (open === '\\(' || open === '\\[') {
    const close = open === '\\(' ? '\\)' : '\\]';
    const body = source.slice(2, -2).trim();
    const mode = open === '\\(' ? 'inline' : 'block';
    for (const match of source.matchAll(/\\[)\]]/g)) {
      if (match[0] === close && !isEscaped(source, match.index)) {
        return match.index === source.length - 2 && body && canWrap(body, mode === 'inline' ? '$' : '$$') ?
          { source: body, mode } : undefined;
      }
    }
  }
  if (needsDisplayMode(source) || (/[\r\n]/.test(source) &&
      /^\\begin\s*\{(?:aligned(?:at)?|gathered|[pBbVv]?matrix|smallmatrix|cases|array)\}/.test(source))) {
    return { source, mode: 'block' };
  }
}

function canWrap(source: string, delimiter: '$' | '$$'): boolean {
  if (delimiter === '$$') {
    return !source.includes('$$');
  }
  return !/[\r\n]/.test(source) && !isEscaped(source, source.length) &&
    !Array.from(source.matchAll(/\$/g)).some(match => !isEscaped(source, match.index));
}

export function targetError(text: string, span: Span): string | undefined {
  switch (protectedRegion(text, span.start, span.end)) {
    case 'code': return '请将公式放在 Markdown 正文中。';
    case 'formula': return '当前位置在已有公式内。请选中包含定界符的完整公式后再编辑。';
  }
}

export function planEdit(text: string, span: Span, formula: Formula, eol: string): FormulaEdit | string {
  const { start, end } = span;
  const { source, mode } = formula;
  if (!source.trim()) {
    return '请输入 LaTeX 公式。';
  }

  const error = targetError(text, span);
  if (error) return error;

  if (mode === 'inline') {
    if (/^[ \t]|[ \t]$/.test(source)) {
      return '请移除行内公式源码前后的空格或制表符。';
    }
    if (!canWrap(source, '$')) {
      return '行内公式需要单行源码。请检查美元符号的转义，或改用块级模式。';
    }
    if (/[\w$\\]/.test(text.charAt(start - 1)) || /[\w$]/.test(text.charAt(end))) {
      return '请在行内公式与相邻的英文、数字或定界符之间留出空格。';
    }
    const replacement = '$' + source + '$';
    return makeEdit(text, span, replacement, start + replacement.length);
  }

  const sourceLines = source.replace(/\r\n|\r|\n/g, eol);
  if (!canWrap(sourceLines, '$$')) {
    return '请移除公式源码中的块级定界符。';
  }
  const first = lineAt(text, start);
  const last = lineAt(text, end);
  const block = '$$' + eol + sourceLines + eol + '$$';
  if (readFormula(text.slice(start, end))?.mode === 'block' &&
      first.start === start && last.end === end) {
    const replacement = end === text.length ? block + eol : block;
    return makeEdit(text, span, replacement, start + block.length + eol.length);
  }
  if (first.start !== last.start ||
      !/^ {0,3}$/.test(text.slice(first.start, start) + text.slice(end, first.end)) ||
      splitsList(text, first)) {
    return blockPositionError;
  }

  const before = first.start > 0 ? lineAt(text, first.start - 1) : undefined;
  const nextOffset = first.end + eol.length;
  const after = nextOffset <= text.length ? lineAt(text, nextOffset) : undefined;
  const paddingBefore = before && text.slice(before.start, before.end).trim() ? eol : '';
  const paddingAfter = !after || text.slice(after.start, after.end).trim() ? eol : '';
  return makeEdit(text, first, paddingBefore + block + paddingAfter,
    first.start + paddingBefore.length + block.length + eol.length);
}

function makeEdit(text: string, span: Span, replacement: string, caret: number): FormulaEdit {
  return { ...span, caret, replacement: text.slice(span.start, span.end) === replacement ? undefined : replacement };
}
