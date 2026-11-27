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

interface ListItem {
  indent: number;
  marker: string;
}

interface MarkdownContext {
  containers: ('quote' | ListItem)[];
  fence?: string;
  htmlEnd?: RegExp;
  paragraph?: boolean;
}

const quotePrefix = /^ {0,3}> ?/;
const thematicBreak = /^ {0,3}(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/;
const heading = /^ {0,3}#{1,6}(?: |$)/;
const setextUnderline = /^ {0,3}(?:=+|-+) *$/;
const blankLine = /^ *$/;

function listItem(line: string, interruptsParagraph = false): ListItem | undefined {
  const prefix = /^( {0,3})([-+*]|\d{1,9}[.)])( +|$)/.exec(line);
  if (!prefix || thematicBreak.test(line)) {
    return;
  }
  const [, leading, marker, spaces] = prefix;
  if (interruptsParagraph && (prefix[0].length === line.length ||
      (marker.length > 1 && Number(marker.slice(0, -1)) !== 1))) {
    return;
  }
  const padding = spaces.length <= 4 && prefix[0].length < line.length ? spaces.length : 1;
  return { indent: leading.length + marker.length + padding, marker: marker.slice(-1) };
}

function expandTabs(line: string): string {
  let extra = 0;
  return line.replace(/\t/g, (_, index: number) => {
    const width = 4 - (index + extra) % 4;
    extra += width - 1;
    return ' '.repeat(width);
  });
}

const blockTags = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|' +
  'dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|' +
  'h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|' +
  'ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
const htmlBlockRules: readonly (readonly [RegExp, RegExp])[] = [
  [/^<(?:pre|script|style|textarea)(?: |>|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^<!--/, /-->/],
  [/^<\?/, /\?>/],
  [/^<![A-Za-z]/, />/],
  [/^<!\[CDATA\[/, /\]\]>/],
  [new RegExp('^</?(?:' + blockTags + ')(?: |/?>|$)', 'i'), blankLine],
];
const tagName = '(?!(?:pre|script|style|textarea)(?=[ />]|$))[a-z][a-z0-9-]*';
const attribute = String.raw` +[a-z_:][a-z0-9_.:-]*(?: *= *(?:"[^"]*"|'[^']*'|[^ "'=<>\x60]+))?`;
const standaloneTag = new RegExp('^(?:</' + tagName + ' *>|<' + tagName +
  '(?:' + attribute + ')* */?>) *$', 'i');

function htmlBlockEnd(line: string, paragraph: boolean): RegExp | undefined {
  const html = /^ {0,3}(<.*)$/.exec(line)?.[1];
  if (!html) {
    return;
  }
  const rule = htmlBlockRules.find(([start]) => start.test(html));
  if (rule) {
    return rule[1];
  }
  // A standalone tag can start a block only outside an open paragraph.
  return !paragraph && standaloneTag.test(html) ? blankLine : undefined;
}

function openingFence(line: string): string | undefined {
  const opening = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
  if (opening && (opening[1][0] === '~' || !opening[2].includes('\x60'))) {
    return opening[1];
  }
}

function canContinueParagraph(line: string): boolean {
  return /\S/.test(line) && !quotePrefix.test(line) && !heading.test(line) &&
    !openingFence(line) && !thematicBreak.test(line) && !listItem(line, true) &&
    !htmlBlockEnd(line, true);
}

function scanLine(content: string, context: MarkdownContext): 'code' | 'html' | undefined {
  let line = expandTabs(content);
  for (const [depth, container] of context.containers.entries()) {
    let prefix: number | undefined;
    if (container === 'quote') {
      prefix = quotePrefix.exec(line)?.[0].length;
    } else if (!line.trim() || line.startsWith(' '.repeat(container.indent))) {
      prefix = container.indent;
    }
    if (prefix === undefined) {
      // An unindented prose line can continue the current list or quote paragraph.
      const sibling = container !== 'quote' && listItem(line)?.marker === container.marker;
      if (context.paragraph && !sibling && canContinueParagraph(line)) {
        return;
      }
      context.containers.length = depth;
      context.fence = undefined;
      context.htmlEnd = undefined;
      context.paragraph = false;
      break;
    }
    line = line.slice(prefix);
  }

  // Container-looking text inside a fence is code. Only the original containers affect its scope.
  if (context.fence) {
    const closing = /^ {0,3}(\x60{3,}|~{3,}) *$/.exec(line)?.[1];
    if (closing && closing[0] === context.fence[0] && closing.length >= context.fence.length) {
      context.fence = undefined;
    }
    return 'code';
  }
  if (context.htmlEnd) {
    if (context.htmlEnd.test(line)) {
      context.htmlEnd = undefined;
    }
    return 'html';
  }

  while (line) {
    const quote = quotePrefix.exec(line);
    if (quote) {
      context.containers.push('quote');
      context.paragraph = false;
      line = line.slice(quote[0].length);
      continue;
    }
    const item = listItem(line, context.paragraph);
    if (!item) {
      break;
    }
    context.containers.push(item);
    context.paragraph = false;
    line = line.slice(item.indent);
  }

  const fence = openingFence(line);
  if (fence) {
    context.fence = fence;
    context.paragraph = false;
    return 'code';
  }
  const htmlEnd = htmlBlockEnd(line, Boolean(context.paragraph));
  if (htmlEnd) {
    context.htmlEnd = htmlEnd.test(line) ? undefined : htmlEnd;
    context.paragraph = false;
    return 'html';
  }
  const wasParagraph = Boolean(context.paragraph);
  context.paragraph = /\S/.test(line) && !heading.test(line) && !thematicBreak.test(line) &&
    (wasParagraph ? !setextUnderline.test(line) : !line.startsWith('    '));
}

function contextBefore(text: string, lineStart: number): MarkdownContext {
  const context: MarkdownContext = { containers: [] };
  for (const line of text.slice(0, lineStart).split(/\r?\n/).slice(0, -1)) {
    scanLine(line, context);
  }
  return context;
}

export function isInMarkdownCode(text: string, offset: number): boolean {
  const line = lineAt(text, offset);
  const content = text.slice(line.start, line.end);
  const block = scanLine(content, contextBefore(text, line.start));
  if (block) {
    return block === 'code';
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

function splitsList(text: string, line: Span): boolean {
  const context = contextBefore(text, line.start);
  const root = context.containers[0];
  if (!root || root === 'quote') {
    return false;
  }
  const indent = ' '.repeat(root.indent);
  const current = expandTabs(text.slice(line.start, line.end));
  if (current.trim() && (context.paragraph || current.startsWith(indent))) {
    return true;
  }
  const next = text.slice(line.end).split(/\r?\n/).find(content => content.trim());
  if (!next) {
    return false;
  }
  const nextLine = expandTabs(next);
  return nextLine.startsWith(indent) || listItem(nextLine)?.marker === root.marker;
}

export function planEdit(text: string, span: Span, formula: Formula, eol: string): FormulaEdit | string {
  const { start, end } = span;
  const { source, mode } = formula;
  if (!source.trim()) {
    return '请输入 LaTeX 公式。';
  }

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
    const replacement = end === text.length ? block + eol : block;
    return { ...span, replacement, caret: start + block.length + eol.length };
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
  return {
    ...first,
    replacement: paddingBefore + block + paddingAfter,
    caret: first.start + paddingBefore.length + block.length + eol.length,
  };
}
