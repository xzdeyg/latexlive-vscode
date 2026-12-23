export interface Span {
  start: number;
  end: number;
}

export function isEscaped(text: string, index: number): boolean {
  let start = index;
  while (text[start - 1] === '\\') {
    start--;
  }
  return (index - start) % 2 === 1;
}

export function lineAt(text: string, offset: number): Span {
  const start = text.slice(0, offset).lastIndexOf('\n') + 1;
  const next = text.indexOf('\n', offset);
  const end = next < 0 ? text.length : next - Number(text[next - 1] === '\r');
  return { start, end };
}

interface ListItem {
  indent: number;
  marker: string;
}

interface HtmlBlock {
  end: RegExp;
  kind: 'code' | 'html';
}

interface MarkdownContext {
  containers: ('quote' | ListItem)[];
  fence?: string;
  html?: HtmlBlock;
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
const htmlBlockRules: readonly (readonly [RegExp, RegExp, HtmlBlock['kind']?])[] = [
  [/^<(?:pre|script|style|textarea)(?: |>|$)/i, /<\/(?:pre|script|style|textarea)>/i, 'code'],
  [/^<!--/, /-->/, 'code'],
  [/^<\?/, /\?>/],
  [/^<![A-Za-z]/, />/],
  [/^<!\[CDATA\[/, /\]\]>/],
  [new RegExp('^</?(?:' + blockTags + ')(?: |/?>|$)', 'i'), blankLine],
];
const tagName = '(?!(?:pre|script|style|textarea)(?=[ />]|$))[a-z][a-z0-9-]*';
const attribute = String.raw` +[a-z_:][a-z0-9_.:-]*(?: *= *(?:"[^"]*"|'[^']*'|[^ "'=<>\x60]+))?`;
const standaloneTag = new RegExp('^(?:</' + tagName + ' *>|<' + tagName +
  '(?:' + attribute + ')* */?>) *$', 'i');

function htmlBlock(line: string, paragraph: boolean): HtmlBlock | undefined {
  const html = /^ {0,3}(<.*)$/.exec(line)?.[1];
  if (!html) {
    return;
  }
  const rule = htmlBlockRules.find(([start]) => start.test(html));
  if (rule) {
    return { end: rule[1], kind: rule[2] ?? 'html' };
  }
  // A standalone tag can start a block only outside an open paragraph.
  return !paragraph && standaloneTag.test(html) ? { end: blankLine, kind: 'html' } : undefined;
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
    !htmlBlock(line, true);
}

function scanLine(content: string, context: MarkdownContext): 'code' | 'html' | 'continuation' | undefined {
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
        return 'continuation';
      }
      context.containers.length = depth;
      context.fence = undefined;
      context.html = undefined;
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
  if (context.html) {
    const { end, kind } = context.html;
    if (end.test(line)) {
      context.html = undefined;
    }
    return kind;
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
  const html = htmlBlock(line, Boolean(context.paragraph));
  if (html) {
    context.html = html.end.test(line) ? undefined : html;
    context.paragraph = false;
    return html.kind;
  }
  const wasParagraph = Boolean(context.paragraph);
  const hasText = /\S/.test(line);
  if (hasText && !wasParagraph && line.startsWith('    ')) {
    return 'code';
  }
  context.paragraph = hasText && !heading.test(line) && !thematicBreak.test(line) &&
    !(wasParagraph && setextUnderline.test(line));
  return wasParagraph && context.paragraph ? 'continuation' : undefined;
}

function contextBefore(text: string, lineStart: number): MarkdownContext {
  const context: MarkdownContext = { containers: [] };
  for (const line of text.slice(0, lineStart).split(/\r?\n/).slice(0, -1)) {
    scanLine(line, context);
  }
  return context;
}

function tableCells(line: string): string[] {
  const cells: string[] = [];
  let start = 0;
  for (const match of line.matchAll(/\|/g)) {
    if (isEscaped(line, match.index)) continue;
    cells.push(line.slice(start, match.index));
    start = match.index + 1;
  }
  cells.push(line.slice(start));
  return cells;
}

function tableHeader(header: string, divider: string): boolean {
  if (!header.includes('|') || !divider.includes('-')) return false;
  const columns = (line: string) => {
    const cells = tableCells(line.replace(/^(?: {0,3}> ?)*/, '').trim());
    if (!cells[0]) cells.shift();
    if (!cells.at(-1)) cells.pop();
    return cells;
  };
  const rules = columns(divider);
  return rules.length > 0 && rules.every(cell => /^:?-+:?$/.test(cell.trim())) &&
    rules.length === columns(header).length;
}

// Group ordinary paragraphs, but tokenize table cells independently.
function* markdownRegions(text: string): Generator<Span & { kind?: 'code' | 'html' }> {
  const context: MarkdownContext = { containers: [] };
  const lines = text.split('\n');
  let start = 0;
  let paragraph: number | undefined;
  let inTable = false;
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/\r$/, '');
    const kind = scanLine(line, context);
    const end = start + line.length;
    if (kind !== 'continuation') inTable = false;
    if (!kind || kind === 'continuation') {
      inTable ||= tableHeader(line, lines[index + 1] ?? '');
    }
    if (paragraph !== undefined && (kind !== 'continuation' || inTable)) {
      yield { start: paragraph, end: start };
      paragraph = undefined;
    }
    if (kind === 'code' || kind === 'html') {
      yield { start, end, kind };
    } else if (inTable) {
      let offset = start;
      for (const cell of tableCells(line)) {
        yield { start: offset, end: offset + cell.length };
        offset += cell.length + 1;
      }
    } else {
      paragraph ??= start;
    }
    start += raw.length + 1;
  }
  if (paragraph !== undefined) yield { start: paragraph, end: text.length };
}

// Only an opening backtick run loses a character when escaped. Closing
// runs inside code are literal, so index them by their full width.
function* inlineTokens(content: string) {
  const tokens = [...content.matchAll(/\x60+|<!--|\$+|\n/g)];
  const next = new Map<number, number>();
  const matches: (number | undefined)[] = [];
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    if (token[0][0] !== '\x60') continue;
    const width = token[0].length;
    matches[i] = next.get(width - Number(isEscaped(content, token.index)));
    next.set(width, i);
  }

  let commentsExhausted = false;
  for (let i = 0; i < tokens.length; i++) {
    const { 0: value, index: start } = tokens[i];
    if (value === '<!--') {
      if (commentsExhausted || isEscaped(content, start)) continue;
      const close = content.indexOf('-->', start + 4);
      if (close < 0) {
        commentsExhausted = true;
        continue;
      }
      yield { kind: 'code', start, end: close + 3 };
      while (i + 1 < tokens.length && tokens[i + 1].index < close + 3) i++;
    } else if (value[0] === '\x60') {
      const close = matches[i];
      if (close === undefined) continue;
      yield { kind: 'code', start, end: tokens[close].index + tokens[close][0].length };
      i = close;
    } else if (value === '\n') {
      yield { kind: 'newline', start, end: start + 1 };
    } else {
      const open = start + Number(isEscaped(content, start));
      const end = start + value.length;
      if (end > open && end - open <= 2) {
        yield { kind: end - open === 2 ? 'block' : 'inline', start: open, end };
      }
    }
  }
}

export function protectedRegion(text: string, start: number, end = start): 'code' | 'formula' | undefined {
  const inside = (open: number, close: number) =>
    (start > open && start < close) || (end > open && end < close);
  let block: number | undefined;
  for (const region of markdownRegions(text)) {
    if (region.start > end && block === undefined) break;
    if (region.kind === 'code') {
      if (inside(region.start - 1, region.end + 1)) return 'code';
      continue;
    }
    if (region.kind === 'html') continue;
    const content = text.slice(region.start, region.end);
    let inline: number | undefined;
    for (const token of inlineTokens(content)) {
      const open = region.start + token.start;
      const close = region.start + token.end;
      if (token.kind === 'code') {
        if (inside(open, close)) return 'code';
        inline = undefined;
      } else if (token.kind === 'newline') {
        inline = undefined;
      } else if (token.kind === 'block') {
        inline = undefined;
        if (block === undefined) {
          block = open;
        } else {
          if (inside(block, close)) return 'formula';
          block = undefined;
        }
      } else if (block === undefined) {
        if (inline !== undefined && !/\s/.test(text[open - 1])) {
          if (inside(inline, close)) return 'formula';
          inline = undefined;
        } else if (close < region.end && !/\s/.test(text[close])) {
          inline = open;
        }
      }
    }
  }
}

export function isInMarkdownCode(text: string, start: number, end = start): boolean {
  return protectedRegion(text, start, end) === 'code';
}

export function splitsList(text: string, line: Span): boolean {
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
