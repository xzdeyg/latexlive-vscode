export interface Formula {
  source: string;
  mode: 'inline' | 'block';
}

export interface Span {
  start: number;
  end: number;
}

interface FormulaEdit extends Span {
  replacement: string;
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

function isEscaped(text: string, index: number): boolean {
  let start = index;
  while (text[start - 1] === '\\') {
    start--;
  }
  return (index - start) % 2 === 1;
}

function canWrap(source: string, delimiter: '$' | '$$'): boolean {
  if (delimiter === '$$') {
    return !source.includes('$$');
  }
  return !/[\r\n]/.test(source) && !isEscaped(source, source.length) &&
    !Array.from(source.matchAll(/\$/g)).some(match => !isEscaped(source, match.index));
}

function lineAt(text: string, offset: number): Span {
  const start = text.slice(0, offset).lastIndexOf('\n') + 1;
  const next = text.indexOf('\n', offset);
  const end = next < 0 ? text.length : next - Number(text[next - 1] === '\r');
  return { start, end };
}

export function isInMarkdownCode(text: string, offset: number): boolean {
  const line = lineAt(text, offset);
  let fence = '';
  for (const content of text.slice(0, line.end).split(/\r?\n/).slice(0, -1)) {
    const match = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(content);
    if (!match) {
      continue;
    }
    const [, marker, tail] = match;
    if (fence) {
      if (marker[0] === fence[0] && marker.length >= fence.length && !tail.trim()) {
        fence = '';
      }
    } else if (marker[0] === '~' || !tail.includes('\x60')) {
      fence = marker;
    }
  }

  const content = text.slice(line.start, line.end);
  if (fence || /^ {0,3}(?:\x60{3,}[^\x60]*|~{3,}.*)$/.test(content)) {
    return true;
  }

  const runs = [...content.matchAll(/\x60+/g)];
  for (let index = 0; index < runs.length; index++) {
    const open = runs[index];
    const length = open[0].length - Number(isEscaped(content, open.index));
    if (!length) {
      continue;
    }
    const close = runs.findIndex((run, candidate) => candidate > index && run[0].length === length);
    if (close !== -1) {
      if (offset - line.start > open.index && offset - line.start < runs[close].index + length) {
        return true;
      }
      index = close;
    }
  }
  return false;
}

export function planEdit(text: string, span: Span, formula: Formula, eol: string): FormulaEdit | string {
  const { start, end } = span;
  const { source, mode } = formula;
  if (!source.trim()) {
    return '请输入 LaTeX 公式。';
  }

  if (mode === 'inline') {
    if (!canWrap(source, '$')) {
      return '行内公式需要单行源码。请检查美元符号的转义，或改用块级模式。';
    }
    if (/[\w$\\]/.test(text.charAt(start - 1)) || /[\w$]/.test(text.charAt(end))) {
      return '请在行内公式与相邻的英文、数字或定界符之间留出空格。';
    }
    const replacement = '$' + source + '$';
    return { ...span, replacement, caret: start + replacement.length };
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
    return { ...span, replacement: block, caret: start + block.length };
  }
  if (first.start !== last.start ||
      !/^ {0,3}$/.test(text.slice(first.start, start) + text.slice(end, first.end))) {
    return blockPositionError;
  }

  const before = first.start > 0 ? lineAt(text, first.start - 1) : undefined;
  const nextOffset = first.end + eol.length;
  const after = nextOffset <= text.length ? lineAt(text, nextOffset) : undefined;
  const paddingBefore = before && text.slice(before.start, before.end).trim() ? eol : '';
  const paddingAfter = !after || text.slice(after.start, after.end).trim() ? eol : '';
  return {
    ...first,
    replacement: paddingBefore + block + paddingAfter,
    caret: first.start + paddingBefore.length + block.length + eol.length,
  };
}
