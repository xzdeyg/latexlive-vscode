import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planEdit, readFormula, readPastedFormula } from '../src/formula.ts';
import { isInMarkdownCode } from '../src/markdown.ts';

test('reads one complete formula and preserves spaces and LaTeX escapes', () => {
  assert.deepEqual(readFormula('$  \\sqrt{x} + \\$  $'), {
    source: '  \\sqrt{x} + \\$  ',
    mode: 'inline',
  });
  assert.deepEqual(readFormula('$$\n\\text{Price: \\$}\n$$'), {
    source: '\\text{Price: \\$}',
    mode: 'block',
  });
  for (const selection of ['x', '$a$ $b$', '$a\nb$', '$$$a$$$', '$a\\$', '$   $']) {
    assert.equal(readFormula(selection), undefined, selection);
  }
});

test('imports TeX delimiters and selects block mode for bare display environments', () => {
  assert.deepEqual(readPastedFormula(String.raw` \( \alpha + x \) `), {
    source: String.raw`\alpha + x`, mode: 'inline',
  });
  const source = String.raw`\begin{align*}a &= b \\ c &= d\end{align*}`;
  assert.deepEqual(readPastedFormula(String.raw`\[ ${source} \]`), { source, mode: 'block' });
  assert.deepEqual(readPastedFormula(source), { source, mode: 'block' });
  assert.equal(readFormula(source), undefined);
  const cases = String.raw`\begin{cases}
x, & x \ge 0 \\
0, & x < 0
\end{cases}`;
  assert.deepEqual(readPastedFormula(cases), { source: cases, mode: 'block' });
  for (const invalid of [String.raw`\(x\) \(y\)`, String.raw`\[x\\]`, String.raw`\( \)`]) {
    assert.equal(readPastedFormula(invalid), undefined, invalid);
  }
});

test('recognizes backtick spans and paired Markdown fences', () => {
  const text = '正文 ``x ` y``\n````js\n```\nlet x = 1;\n````\n正文\n~~~ txt\nhere\n~~~~\n继续。';
  assert.equal(isInMarkdownCode(text, text.indexOf(' y')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('let')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('here')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('继续')), false);
  assert.equal(isInMarkdownCode('one ` unpaired', 10), false);
});

test('protects multiline code spans only within the same Markdown paragraph', () => {
  for (const text of [
    '说明 `第一行\n$x$` 后是 $y$',
    '> 引用 ``第一行 `\r\n> $x$`` 后是 $y$',
    '- 列表 `第一行\n  $x$` 后是 $y$',
    '未配对 `\n\n$y$ 下一段才有 `',
    '# 标题 `\n$y$ 正文 `',
  ]) {
    const code = text.indexOf('$x$');
    if (code >= 0) assert.equal(isInMarkdownCode(text, code, code + 3), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('$y$')), false, text);
  }
});

test('pairs table code spans only within one cell, including header and escaped pipes', () => {
  for (const text of [
    '| stray ` | `$x$` | $y$ |\n|---|---|---|',
    'A | B\r\n:--- | ---:\r\nstray ` | text\r\n`a\\|$x$` | $y$',
    '> | A | B |\n> |---|---|\n> | stray `` | ``$x$`` $y$ |',
    '| A | B |\n|---|---|\n| ` | $y$ ` |\n| `$x$` | ok |',
  ]) {
    const start = text.indexOf('$x$');
    assert.equal(isInMarkdownCode(text, start, start + 3), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('$y$')), false, text);
  }
  const prose = '正文 `a | b\n$x$`';
  assert.equal(isInMarkdownCode(prose, prose.indexOf('$x$')), true);
});

test('rejects insertions inside existing math and partial replacements', () => {
  for (const text of ['前 $a + b$ 后', '$$a + b$$', '$$\r\na + b\r\n$$', '$x$ 和 $a + b$', '$a \\$ + b$',
    '$x+(y)$。', '$a + \\$$', '$a + -b$', '$$\na + b\n$$']) {
    const start = text.indexOf('+');
    assert.match(planEdit(text, { start, end: start }, { source: 'y', mode: 'inline' }, '\n'), /完整公式/, text);
  }
  const block = '$$\na\n\nb\n$$';
  const start = block.indexOf('\n\n') + 1;
  assert.match(planEdit(block, { start, end: start }, { source: 'y', mode: 'block' }, '\n'), /完整公式/);
  assert.match(planEdit('$$a$$', { start: 1, end: 4 }, { source: 'y', mode: 'inline' }, '\n'), /完整公式/);
});

test('matches literal closing runs and comments without consuming the rest of a long paragraph', () => {
  for (const text of [
    '开头 \` unmatched ``$x$`` $y$',
    '开头 \\``$x$` $y$',
    '开头 <!-- ` $x$ --> $y$ `',
    '开头 `<!-- $x$` $y$ -->',
    'row `foo`\n'.repeat(40000) + '`$x$` $y$',
  ]) {
    assert.equal(isInMarkdownCode(text, text.indexOf('$x$')), true);
    assert.equal(isInMarkdownCode(text, text.indexOf('$y$')), false);
  }
});

test('ignores escaped, unmatched and code dollars when locating existing math', () => {
  for (const text of ['\\$a + b$', 'a $x + b', '`$a` + b$', '~~~\n$$\n~~~\n + \n$$', '$x$ + $y$', '价格 $5 + $6']) {
    const start = text.indexOf('+');
    assert.equal(typeof planEdit(text, { start, end: start }, { source: 'z', mode: 'inline' }, '\n'), 'object', text);
  }
});

test('protects raw HTML blocks and comments while allowing surrounding prose', () => {
  for (const text of [
    '<pre class="example">\n$x$\n</pre>\n\n$y$',
    '> <!--\r\n> $x$\r\n> -->\r\n> $y$',
    '正文 <!-- 说明\n$x$ --> 然后是 $y$',
  ]) {
    const nonProse = text.indexOf('$x$');
    assert.equal(isInMarkdownCode(text, nonProse, nonProse + 3), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('$y$')), false, text);
  }
});

test('checks both selection ends using the same Markdown context', () => {
  const text = '正文 `inline`\n~~~\ncode\n~~~\n更多 `code span` 和正文';
  const afterFence = text.indexOf('更多');
  assert.equal(isInMarkdownCode(text, 0, text.indexOf('inline')), true);
  assert.equal(isInMarkdownCode(text, 0, text.indexOf('\ncode') + 1), true);
  assert.equal(isInMarkdownCode(text, afterFence, text.indexOf('code span')), true);
  assert.equal(isInMarkdownCode(text, 0, afterFence), false);
});

test('protects indented code blocks while allowing indented paragraph continuations', () => {
  for (const text of ['标题\n\n    $x$\n    more\n\n正文', '标题\r\n\r\n\t$x$\r\n\r\n正文',
    '- 列表\n\n      $x$\n\n正文', '> 标题\n>\n>     $x$\n\n正文']) {
    const formula = text.indexOf('$x$');
    assert.equal(isInMarkdownCode(text, formula, formula + 3), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('正文')), false, text);
  }

  const paragraph = '正文第一行\n    第二行 $x$';
  assert.equal(isInMarkdownCode(paragraph, paragraph.indexOf('$x$')), false);
});

test('recognizes fences in lists and blockquotes without leaking into prose', () => {
  const examples = [
    ['- ```js', '  demo', '  ```', '正文'],
    ['1. item', '', '   ```js', '   demo', '   ```', '正文'],
    ['> ~~~ js', '> demo', '> ~~~', '正文'],
    ['> - ```js', '>   demo', '>   ```', '> 正文', '正文'],
    ['> ```js', '> demo', '正文'],
    ['- item', '  - ~~~', '    demo', '    ~~~', '  正文', '正文'],
  ];
  for (const lines of examples) {
    const text = lines.join('\n');
    const opening = text.indexOf(lines.find(line => /`{3}|~{3}/.test(line)));
    assert.equal(isInMarkdownCode(text, opening), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('demo')), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('正文')), false, text);
    assert.equal(isInMarkdownCode(text, text.lastIndexOf('正文')), false, text);
  }
});

test('only list markers allowed to interrupt a paragraph change fence indentation', () => {
  for (const marker of ['2. item', '3) item', '01.', '-   ']) {
    const text = ['paragraph', marker, '   ~~~', 'code', '~~~', 'after'].join('\n');
    assert.equal(isInMarkdownCode(text, text.indexOf('code')), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('after')), false, text);
  }

  for (const before of ['paragraph\n1. item', 'paragraph\n\n2. item',
    '1. first\n2. sibling', 'heading\n===\n2. item']) {
    const text = [before, '   ~~~', '   code', '   ~~~', 'after'].join('\n');
    assert.equal(isInMarkdownCode(text, text.indexOf('code')), true, text);
    assert.equal(isInMarkdownCode(text, text.indexOf('after')), false, text);
  }
});

test('rejects delimiter-adjacent inline spaces and tabs while preserving inner spaces', () => {
  const span = { start: 0, end: 0 };
  for (const source of [' x', 'x ', '\tx', 'x\t', readFormula('$ x $').source]) {
    assert.match(planEdit('', span, { source, mode: 'inline' }, '\n'), /前后.*空格/);
  }
  const edit = planEdit('', span, { source: 'x + y', mode: 'inline' }, '\n');
  assert.equal(apply('', edit), '$x + y$');
});

test('replaces the selected formula using UTF-16 offsets', () => {
  const text = '🙂 $x$ 和 $x$。';
  const start = text.lastIndexOf('$x$');
  const edit = planEdit(text, { start, end: start + 3 }, { source: 'y^2', mode: 'inline' }, '\n');
  assert.deepEqual(edit, { start, end: start + 3, replacement: '$y^2$', caret: start + 5 });
  assert.equal(apply(text, edit), '🙂 $x$ 和 $y^2$。');
});

test('switches a standalone selection between inline and block modes', () => {
  const source = String.raw`\frac{1}{2}`;
  const before = '第一段\r\n\r\n';
  const after = '\r\n\r\n第二段';
  const inline = '$' + source + '$';
  const block = '$$\r\n' + source + '\r\n$$';
  const start = before.length;
  const toBlock = planEdit(before + inline + after, { start, end: start + inline.length },
    { source, mode: 'block' }, '\r\n');
  assert.equal(apply(before + inline + after, toBlock), before + block + after);
  assert.deepEqual(readFormula(block), { source, mode: 'block' });

  const toInline = planEdit(before + block + after, { start, end: start + block.length },
    { source, mode: 'inline' }, '\r\n');
  assert.equal(apply(before + block + after, toInline), before + inline + after);
});

test('inserts a standalone block between LF paragraphs', () => {
  const text = '上一段\n\n下一段';
  const offset = text.indexOf('\n') + 1;
  const edit = planEdit(text, { start: offset, end: offset }, { source: 'x', mode: 'block' }, '\n');
  const updated = apply(text, edit);
  assert.equal(updated, '上一段\n\n$$\nx\n$$\n\n下一段');
  assert.equal(updated.slice(edit.caret), '\n下一段');
});

test('preserves CRLF when writing a pasted multiline formula', () => {
  const text = '上一段\r\n\r\n下一段';
  const offset = text.indexOf('\n') + 1;
  const formula = readFormula('$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$');
  const edit = planEdit(text, { start: offset, end: offset }, formula, '\r\n');
  assert.equal(apply(text, edit),
    '上一段\r\n\r\n$$\r\n\\begin{aligned}\r\na &= b \\\\\r\nc &= d\r\n\\end{aligned}\r\n$$\r\n\r\n下一段');
});

test('moves the caret to the next line after replacing a block', () => {
  const formula = { source: 'y', mode: 'block' };
  const original = '$$\nx\n$$';
  const span = { start: 0, end: original.length };
  const withTextAfter = original + '\n\n下一段';
  const edit = planEdit(withTextAfter, span, formula, '\n');
  assert.equal(apply(withTextAfter, edit), '$$\ny\n$$\n\n下一段');
  assert.equal(edit.caret, '$$\ny\n$$\n'.length);

  const atEof = '$$\r\nx\r\n$$';
  const eofEdit = planEdit(atEof, { start: 0, end: atEof.length }, formula, '\r\n');
  assert.equal(apply(atEof, eofEdit), '$$\r\ny\r\n$$\r\n');
  assert.equal(eofEdit.caret, eofEdit.replacement.length);
});

test('plans caret movement without a write for an unchanged formula', () => {
  const source = '$x$';
  assert.deepEqual(planEdit(source, { start: 0, end: source.length }, { source: 'x', mode: 'inline' }, '\n'),
    { start: 0, end: source.length, caret: source.length, replacement: undefined });
  const block = '$$\nx\n$$\n';
  const end = block.length - 1;
  assert.deepEqual(planEdit(block, { start: 0, end }, { source: 'x', mode: 'block' }, '\n'),
    { start: 0, end, caret: block.length, replacement: undefined });
});

test('protects list continuations and siblings across blank lines', () => {
  const formula = { source: 'x', mode: 'block' };
  for (const [before, blank, after] of [
    ['- item', '  ', '  continuation'],
    ['- item\nlazy continuation', '', '  second paragraph'],
    ['1. item\n   more', '', '   continuation'],
    ['- item', '', '- sibling'],
    ['- item\n  - child', '', '    > child quote'],
  ]) {
    const text = before + '\n' + blank + '\n' + after;
    const offset = before.length + 1;
    assert.match(planEdit(text, { start: offset, end: offset }, formula, '\n'), /空行/, text);
  }

  const continuation = '- item\n  $x$\n\n正文';
  const start = continuation.indexOf('$x$');
  assert.match(planEdit(continuation, { start, end: start + 3 }, formula, '\n'), /空行/);

  for (const [before, after] of [
    ['- item', '正文'],
    ['- item', '+ separate list'],
    ['- - -', '- first item'],
    ['> 前一段', '> 新引用'],
  ]) {
    const text = before + '\n\n' + after;
    const offset = before.length + 1;
    const edit = planEdit(text, { start: offset, end: offset }, formula, '\n');
    assert.equal(apply(text, edit), before + '\n\n$$\nx\n$$\n\n' + after);
  }
});

test('offers an actionable message for unsupported insertion positions', () => {
  assert.match(planEdit('段落', { start: 1, end: 1 }, { source: 'x', mode: 'block' }, '\n'), /空行/);
  assert.match(planEdit('abc', { start: 1, end: 1 }, { source: 'x', mode: 'inline' }, '\n'), /空格/);
});

test('autolinks and inline HTML keep a lazy paragraph inside a list', () => {
  const formula = { source: 'x', mode: 'block' };
  for (const before of [
    '- <https://example.com>',
    '- <user@example.com>',
    '- <span class="x">item</span>',
    '- item\n  <span class="x">',
    '- item\n2. still prose',
  ]) {
    const text = before + '\nlazy continuation\n\n  second paragraph';
    const offset = text.indexOf('\n\n') + 1;
    assert.match(planEdit(text, { start: offset, end: offset }, formula, '\n'), /空行/, text);
  }
});

test('HTML block starts do not establish a lazy list paragraph', () => {
  const formula = { source: 'x', mode: 'block' };
  for (const start of ['<div>', '<!--', '<span title="x > y">']) {
    const before = '- ' + start + '\nprose';
    const text = before + '\n\n  separate paragraph';
    const offset = before.length + 1;
    const edit = planEdit(text, { start: offset, end: offset }, formula, '\n');
    assert.equal(apply(text, edit), before + '\n\n$$\nx\n$$\n\n  separate paragraph');
  }
  const htmlThenFence = '<div>\n~~~\nHTML contents\n\n~~~\nactual code\n~~~\nafter';
  assert.equal(isInMarkdownCode(htmlThenFence, htmlThenFence.indexOf('HTML contents')), false);
  assert.equal(isInMarkdownCode(htmlThenFence, htmlThenFence.indexOf('actual code')), true);
  assert.equal(isInMarkdownCode(htmlThenFence, htmlThenFence.indexOf('after')), false);
});

function apply(text, edit) {
  assert.equal(typeof edit, 'object');
  return edit.replacement === undefined ? text :
    text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
}
