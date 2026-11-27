import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isInMarkdownCode, planEdit, readFormula } from '../src/formula.ts';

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

test('recognizes backtick spans and paired Markdown fences', () => {
  const text = '正文 ``x ` y``\n````js\n```\nlet x = 1;\n````\n正文\n~~~ txt\nhere\n~~~~\n继续。';
  assert.equal(isInMarkdownCode(text, text.indexOf(' y')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('let')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('here')), true);
  assert.equal(isInMarkdownCode(text, text.indexOf('继续')), false);
  assert.equal(isInMarkdownCode('one ` unpaired', 10), false);
});

test('replaces the selected formula using UTF-16 offsets', () => {
  const text = '🙂 $x$ 和 $x$。';
  const start = text.lastIndexOf('$x$');
  const edit = planEdit(text, { start, end: start + 3 }, { source: 'y^2', mode: 'inline' }, '\n');
  assert.deepEqual(edit, { start, end: start + 3, replacement: '$y^2$', caret: start + 5 });
  assert.equal(apply(text, edit), '🙂 $x$ 和 $y^2$。');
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

test('offers an actionable message for unsupported insertion positions', () => {
  assert.match(planEdit('段落', { start: 1, end: 1 }, { source: 'x', mode: 'block' }, '\n'), /空行/);
  assert.match(planEdit('abc', { start: 1, end: 1 }, { source: 'x', mode: 'inline' }, '\n'), /空格/);
});

function apply(text, edit) {
  assert.equal(typeof edit, 'object');
  return text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
}
