import { needsDisplayMode, type Formula } from '../src/formula.ts';
import { isEscaped, type Span } from '../src/markdown.ts';

export interface Shortcut {
  label: string;
  template: string;
  example?: string;
  // Offsets in the template after its first placeholder.
  nextPlaceholder?: Span;
  block?: boolean;
}

export interface SourceEdit {
  text: string;
  selection: Span;
}

export interface ShortcutTabStop {
  current: Span;
  next: Span;
}

interface EnvironmentRange extends Span {
  opening: string;
  closing: string;
}

export interface Draft extends Formula {
  environments?: EnvironmentRange[];
}

export function fillShortcut(
  source: string, range: Span, shortcut: Shortcut, selectedText = source.slice(range.start, range.end),
): SourceEdit & { tabStop?: ShortcutTabStop } {
  const marker = shortcut.template.indexOf('□');
  const value = selectedText || shortcut.example || 'x';
  let text = marker === -1 ? shortcut.template : shortcut.template.replace('□', () => value);
  const previous = /\\[A-Za-z]+$/.exec(source.slice(0, range.start));
  const prefix = previous && !isEscaped(source, previous.index) && /^[A-Za-z]/.test(text) ? ' ' : '';
  const command = /\\[A-Za-z]+$/.exec(text);
  if (command && !isEscaped(text, command.index) && /^[A-Za-z]/.test(source.slice(range.end, range.end + 1))) {
    text += ' ';
  }
  const start = range.start + prefix.length + (marker === -1 ? text.length : marker);
  const selection = { start, end: start + (marker === -1 ? 0 : value.length) };
  const edit = { text: prefix + text, selection };
  if (marker === -1 || !shortcut.nextPlaceholder) return edit;

  const offset = range.start + prefix.length + value.length - 1;
  const { start: nextStart, end: nextEnd } = shortcut.nextPlaceholder;
  return { ...edit, tabStop: { current: selection, next: { start: offset + nextStart, end: offset + nextEnd } } };
}

export function rebaseShortcutTabStop(tabStop: ShortcutTabStop, before: string, after: string): ShortcutTabStop | undefined {
  const { current, next } = tabStop;
  const delta = after.length - before.length;
  const end = current.end + delta;
  if (end < current.start || !after.startsWith(before.slice(0, current.start)) ||
      !after.endsWith(before.slice(current.end))) return;

  return { current: { start: current.start, end }, next: { start: next.start + delta, end: next.end + delta } };
}

export function normalizeColor(value: string): string | undefined {
  const color = value.trim();
  if (/^#?[\da-f]{6}$/i.test(color)) {
    return '#' + color.replace(/^#/, '').toUpperCase();
  }
  const channels = color.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/)?.slice(1).map(Number);
  if (channels?.every(channel => channel <= 255)) {
    return '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
}

const tex = String.raw;
export const environmentExamples = {
  align: tex`□ &= b \\
c &= d`,
  aligned: tex`□ &= b \\
c &= d`,
  gathered: tex`□ = b \\
c = d`,
  cases: tex`□, & x \ge 0 \\
0, & x < 0`,
  split: tex`□ &= b + c \\
&= d`,
  array: tex`□ & b \\
c & d`,
};
export type Environment = keyof typeof environmentExamples | 'none';

export function rebaseEnvironments(
  environments: readonly EnvironmentRange[], range: Span, replacementLength: number,
): EnvironmentRange[] {
  const delta = replacementLength - (range.end - range.start);
  const result: EnvironmentRange[] = [];
  for (const environment of environments) {
    if (range.end <= environment.start) {
      result.push({ ...environment, start: environment.start + delta, end: environment.end + delta });
    } else if (range.start >= environment.end) {
      result.push(environment);
    } else if (range.start >= environment.start + environment.opening.length &&
        range.end <= environment.end - environment.closing.length) {
      result.push({ ...environment, end: environment.end + delta });
    }
  }
  return result;
}

export function changedSpan(before: string, after: string): Span & { replacementLength: number } {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start++;
  }
  let end = before.length;
  let afterEnd = after.length;
  while (end > start && afterEnd > start && before[end - 1] === after[afterEnd - 1]) {
    end--;
    afterEnd--;
  }
  return { start, end, replacementLength: afterEnd - start };
}

// Consume escaped characters, verbatim text and comments before looking for structure.
const texTokens = /\\verb\*?([^\sA-Za-z]).*?\1|\\(begin|end)\s*\{([A-Za-z]+\*?)\}|\\\\|\\[A-Za-z]+|\\[^\r\n]|%[^\r\n]*|[{}&]/g;

export function hasEqnarray(source: string): boolean {
  for (const [, , command, name] of source.matchAll(texTokens)) {
    if (command === 'begin' && (name === 'eqnarray' || name === 'eqnarray*')) return true;
  }
  return false;
}

function readLayout(source: string): { columns: number[]; hasComment: boolean } {
  const columns = [1];
  let groups = 0;
  let environments = 0;
  let hasComment = false;
  for (const [token, , command] of source.matchAll(texTokens)) {
    if (command) {
      environments += command === 'begin' ? 1 : -1;
    } else if (token.startsWith('%')) {
      hasComment = true;
    } else if (token === '{' || token === '}') {
      groups += token === '{' ? 1 : -1;
    } else if (groups === 0 && environments === 0) {
      if (token === '&') {
        columns[columns.length - 1]++;
      } else if (token === '\\\\' || token === '\\cr' || token === '\\newline') {
        columns.push(1);
      }
    }
  }
  return { columns, hasComment };
}

function wholeEnvironment(source: string, range: Span): { name: string; body: Span } | undefined {
  const text = source.slice(range.start, range.end);
  const stack: string[] = [];
  let bodyStart = 0;
  for (const match of text.matchAll(texTokens)) {
    const [token, , command, name] = match;
    if (command === 'begin') {
      if (!stack.length) {
        if (match.index !== 0) return;
        bodyStart = token.length;
      }
      stack.push(name);
    } else if (command === 'end') {
      if (stack.pop() !== name) return;
      if (!stack.length && match.index + token.length === text.length) {
        return { name, body: { start: range.start + bodyStart, end: range.start + match.index } };
      }
    }
  }
}

function trimSpan(source: string, range: Span): Span {
  const text = source.slice(range.start, range.end).trimStart();
  const start = range.end - text.length;
  return { start, end: start + text.trimEnd().length };
}

function editableBody(source: string, range: Span): Span {
  const trimmed = trimSpan(source, range);
  const outer = wholeEnvironment(source, trimmed);
  if (!outer) return trimmed;
  const body = trimSpan(source, outer.body);
  if (outer.name === 'equation*' || outer.name === 'equation') {
    const inner = wholeEnvironment(source, body);
    return inner?.name === 'split' ? trimSpan(source, inner.body) : trimmed;
  }
  if (outer.name === 'array') {
    const columns = /^\{[lcr|:]+\}/.exec(source.slice(body.start, body.end));
    return columns ? trimSpan(source, { start: body.start + columns[0].length, end: body.end }) : trimmed;
  }
  return outer.name === 'align*' || Object.hasOwn(environmentExamples, outer.name) ? body : trimmed;
}

function environmentBody(environment: EnvironmentRange): Span {
  return { start: environment.start + environment.opening.length, end: environment.end - environment.closing.length };
}

interface EnvironmentEdit extends SourceEdit {
  range: Span;
  draft: Draft;
}

export function changeEnvironment(
  draft: Draft, selection: Span, environment: Environment, columns: string,
): EnvironmentEdit | string {
  const { source, environments = [] } = draft;
  const requested = selection.start === selection.end ? { start: 0, end: source.length } : selection;
  const intact = environments.filter(item => {
    const body = environmentBody(item);
    return source.slice(item.start, body.start) === item.opening && source.slice(body.end, item.end) === item.closing;
  });
  const matchesSelection = (span: Span) => span.start === requested.start && span.end === requested.end;
  const owned = intact.find(matchesSelection) ?? intact.find(item => matchesSelection(environmentBody(item))) ??
    (environment === 'none' ? intact.filter(item => {
      const body = environmentBody(item);
      return requested.start >= body.start && requested.end <= body.end;
    }).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] : undefined);
  const range = owned ?? requested;
  if (environment === 'none' && !owned) {
    return '请选中由环境工具添加的完整公式环境。';
  }
  if (environment === 'array' && !/^[lcr]+$/.test(columns)) {
    return '列对齐只接受 l（左）、c（中）、r（右），例如 lr。';
  }

  const bodyRange = owned ? environmentBody(owned) : editableBody(source, range);
  const body = source.slice(bodyRange.start, bodyRange.end);
  const empty = !body.trim();
  const { columns: rows, hasComment } = readLayout(body);
  const maxColumns = environment === 'array' ? columns.length :
    environment === 'cases' || environment === 'split' ? 2 :
    environment === 'gathered' || environment === 'none' ? 1 : Infinity;
  if (rows.some(count => count > maxColumns) || (environment === 'none' && rows.length > 1)) {
    return environment === 'none' ? '请先调整正文中的分行或对齐标记，再解除环境。' :
      '当前环境的列数与公式不匹配。请调整 & 或列对齐设置。';
  }

  let opening = '';
  let closing = '';
  if (environment !== 'none') {
    const name = environment === 'align' ? 'align*' : environment;
    opening = `\\begin{${name}}`;
    closing = `\\end{${name}}`;
    if (environment === 'array') opening += '{' + columns + '}';
    if (environment === 'split') {
      opening = '\\begin{equation*}' + opening;
      closing += '\\end{equation*}';
    }
    if (empty || /[\r\n]/.test(body) || hasComment) {
      opening += '\n';
      closing = '\n' + closing;
    }
  }

  let fill = body;
  if (empty && environment !== 'none') {
    let example: string = environmentExamples[environment];
    if (environment === 'array' && columns.length !== 2) {
      const first = Array.from(columns, (_, index) => index === 0 ? '□' : `x_{${index + 1}}`).join(' & ');
      const second = Array.from(columns, (_, index) => `y_{${index + 1}}`).join(' & ');
      example = first + ' \\\\\n' + second;
    }
    fill = example.replace('□', 'x');
  }
  const text = opening + fill + closing;
  const updated = source.slice(0, range.start) + text + source.slice(range.end);
  // Keep ownership of environments inside the unchanged body. An inserted example replaces the whole range.
  const nextEnvironments = fill === body ? rebaseEnvironments(
    rebaseEnvironments(environments, { start: bodyRange.end, end: range.end }, closing.length),
    { start: range.start, end: bodyRange.start }, opening.length,
  ) : rebaseEnvironments(environments, range, text.length);
  if (opening) {
    nextEnvironments.push({ start: range.start, end: range.start + text.length, opening, closing });
  }
  const start = range.start + opening.length;
  return {
    text,
    range,
    selection: { start, end: start + (empty ? Math.min(fill.length, 1) : fill.length) },
    draft: {
      source: updated,
      mode: environment === 'align' || environment === 'split' || needsDisplayMode(updated) ||
        /[\r\n]/.test(updated) ? 'block' : draft.mode,
      environments: nextEnvironments,
    },
  };
}
