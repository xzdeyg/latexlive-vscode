import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import katex from 'katex';
import { needsDisplayMode, planEdit, readFormula, readPastedFormula } from '../src/formula.ts';
import { isInMarkdownCode } from '../src/markdown.ts';
import { categories, colors, findShortcuts, fonts, quickShortcuts, sizes } from '../webview/formulaCatalog.ts';
import { changeEnvironment, environmentExamples, fillShortcut, normalizeColor } from '../webview/formulaTools.ts';

const dir = new URL('../out/qa/', import.meta.url);
await mkdir(dir, { recursive: true });
const counts = {};
const failures = [];
function check(kind, item, validate) {
  const totals = (counts[kind] ??= { passed: 0, failed: 0 });
  try {
    validate();
    totals.passed++;
    return true;
  } catch (error) {
    totals.failed++;
    failures.push({ kind, item, detail: error.message });
    return false;
  }
}

const identity = (shortcut) =>
  JSON.stringify([shortcut.template, shortcut.example || 'x', Boolean(shortcut.block)]);
const withEol = (source, eol) => source.replace(/\r\n|\r|\n/g, eol);
const cursor = { start: 0, end: 0 };
const modeFor = (shortcut, source) => (shortcut.block || /\r|\n/.test(source) ? 'block' : 'inline');
const selectedText = (source, span) => source.slice(span.start, span.end);
const render = (source, displayMode, macros = {}) => {
  assert.match(
    katex.renderToString(source, { displayMode, macros, trust: false, throwOnError: true }),
    /class="katex"/,
  );
};

function apply(text, edit) {
  assert.equal(typeof edit, 'object', String(edit));
  return edit.replacement === undefined
    ? text
    : text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
}

const items = categories.flatMap((category, categoryIndex) =>
  category.groups
    .flatMap((group) => group.shortcuts)
    .map((shortcut, index) => ({ category: category.label, categoryIndex, index, shortcut })),
);
assert.equal(items.length, 412, 'Review catalog coverage when the entry count changes');
const fixtures = [];
for (const { category, categoryIndex, index, shortcut } of items) {
  const name = `${category} ${index + 1} ${shortcut.label}`;
  const first = fillShortcut('', cursor, shortcut);
  const mode = modeFor(shortcut, first.text);
  const marker = shortcut.template.includes('□');
  const example = shortcut.example || 'x';
  const expected = shortcut.template.replace('□', () => example);
  const row = {
    category,
    categoryIndex,
    index,
    label: shortcut.label,
    latex: expected,
    mode,
    selected: marker ? example : '',
    compoundLatex: marker ? shortcut.template.replace('□', 'u+v') : null,
    checks: {},
  };
  fixtures.push(row);
  const run = (kind, validate) => {
    row.checks[kind] = check(kind, name, validate);
  };
  run('catalog order', () => assert.equal(findShortcuts('', categoryIndex)[index].shortcut, shortcut));
  run('default insert', () => {
    assert.equal(first.text, expected);
    assert.equal(selectedText(first.text, first.selection), row.selected);
    assert.ok(first.selection.start >= 0 && first.selection.end <= first.text.length);
  });
  run('picker thumbnail', () => render(first.text, true));
  run('KaTeX in automatic mode', () => render(first.text, mode === 'block'));
  run('search exact label', () => {
    const matches = findShortcuts(shortcut.label, categoryIndex);
    assert.ok(
      matches.slice(0, 40).some((match) => identity(match.shortcut) === identity(shortcut)),
      `Outside the picker result limit (rank ${matches.findIndex((match) => identity(match.shortcut) === identity(shortcut)) + 1})`,
    );
  });
  const notation = findShortcuts('', categoryIndex)[index].notation;
  if (/^\\[A-Za-z]+/.test(notation))
    run('search LaTeX command', () => {
      assert.ok(
        findShortcuts(notation, categoryIndex)
          .slice(0, 40)
          .some((match) => identity(match.shortcut) === identity(shortcut)),
        notation,
      );
    });

  if (marker) {
    for (const value of ['z', 'u+v']) {
      run(`wrap selection ${value}`, () => {
        const edit = fillShortcut(value, { start: 0, end: value.length }, shortcut);
        assert.equal(
          edit.text,
          shortcut.template.replace('□', () => value),
        );
        assert.equal(selectedText(edit.text, edit.selection), value);
        render(edit.text, mode === 'block');
      });
    }
  }

  for (const [nameEol, eol] of [
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ]) {
    const latex = withEol(expected, eol);
    const written = mode === 'inline' ? `$${latex}$` : `$$${eol}${latex}${eol}$$`;
    run(`${nameEol} empty document`, () => {
      const edit = planEdit('', cursor, { source: first.text, mode }, eol);
      assert.equal(apply('', edit), mode === 'block' ? written + eol : written);
      assert.deepEqual(readFormula(written), { source: latex, mode });
    });
    run(`${nameEol} paste Markdown delimiters`, () => {
      assert.deepEqual(readPastedFormula(written), { source: latex, mode });
    });
    run(`${nameEol} paste TeX delimiters`, () => {
      const pasted = mode === 'inline' ? `\\(${latex}\\)` : `\\[${latex}\\]`;
      assert.deepEqual(readPastedFormula(pasted), { source: latex, mode });
    });
    run(`${nameEol} explicit alternative mode`, () => {
      if (mode === 'block') {
        assert.match(planEdit('', cursor, { source: first.text, mode: 'inline' }, eol), /单行/);
      } else {
        assert.equal(
          apply('', planEdit('', cursor, { source: first.text, mode: 'block' }, eol)),
          `$$${eol}${latex}${eol}$$${eol}`,
        );
      }
    });
    run(`${nameEol} adjacent prose`, () => {
      const before = mode === 'inline' ? '🙂 中文' : '前一段' + eol + eol;
      const after = mode === 'inline' ? '后文。' : eol + '后一段';
      const text = before + after;
      const edit = planEdit(text, { start: before.length, end: before.length }, { source: first.text, mode }, eol);
      assert.equal(apply(text, edit), before + written + (mode === 'block' ? eol : '') + after);
    });
    run(`${nameEol} replace existing`, () => {
      const before = mode === 'block' ? `前文${eol}${eol}` : '🙂 前文';
      const old = mode === 'block' ? `$$${eol}x${eol}$$` : '$x$';
      const after = mode === 'block' ? `${eol}${eol}后文` : '后文';
      const text = before + old + after;
      const selected = { start: before.length, end: before.length + old.length };
      const edit = planEdit(text, selected, { source: first.text, mode }, eol);
      assert.equal(apply(text, edit), before + written + after);
    });
  }
}

for (const shortcut of quickShortcuts)
  check('quick shortcut', shortcut.label, () => {
    const source = fillShortcut('', cursor, shortcut).text;
    render(source, false);
    assert.ok(fixtures.some((row) => row.latex === source));
  });
for (const [label, command, example] of fonts)
  check('font', label, () => render(`\\${command}{${example}}+y`, false));
for (const [label, command] of sizes) check('size', label, () => render(`{\\${command} x}+y`, false));
for (const [label, color] of colors)
  check('preset color', label, () => render(`\\textcolor{${color}}{x}+y`, false));
for (const [value, expected] of [
  ['#ab01ff', '#AB01FF'],
  ['030cff', '#030CFF'],
  ['0, 128, 255', '#0080FF'],
  ['000,000,000', '#000000'],
  ['255,255,255', '#FFFFFF'],
  ['#123', undefined],
  ['256,0,1', undefined],
  ['-1,0,1', undefined],
  ['1.5,0,1', undefined],
  ['1,2', undefined],
  ['1,2,3,4', undefined],
  ['', undefined],
]) {
  check('custom RGB', value, () => assert.equal(normalizeColor(value), expected));
}

for (const kind of Object.keys(environmentExamples)) {
  for (const value of ['', 'x+y', 'z^{2}'])
    check('environment apply', `${kind} ${value}`, () => {
      const edit = changeEnvironment({ source: value, mode: 'inline' }, cursor, kind, 'lr');
      assert.equal(typeof edit, 'object', String(edit));
      render(edit.draft.source, edit.draft.mode === 'block');
      assert.match(edit.draft.source, new RegExp(`\\\\begin\\{${kind}`));
      if (value) assert.ok(edit.draft.source.includes(value));
    });
}
for (const columns of ['l', 'cr', 'lcr', 'lcrl', 'lcrlc'])
  check('array column count', columns, () => {
    const edit = changeEnvironment({ source: '', mode: 'inline' }, cursor, 'array', columns);
    assert.equal(typeof edit, 'object', String(edit));
    render(edit.draft.source, true);
    assert.ok(edit.draft.source.startsWith(`\\begin{array}{${columns}}`));
  });
check('remove environment', 'owned', () => {
  const added = changeEnvironment({ source: 'x', mode: 'inline' }, cursor, 'aligned', '');
  const removed = changeEnvironment(added.draft, cursor, 'none', '');
  assert.equal(removed.draft.source, 'x');
});
check('remove environment', 'user-supplied wrapper', () => {
  assert.match(
    changeEnvironment({ source: '\\begin{aligned}x\\end{aligned}', mode: 'inline' }, cursor, 'none', ''),
    /环境工具/,
  );
});
check('remove environment', 'alignment-dependent wrapper', () => {
  const added = changeEnvironment({ source: 'a&b', mode: 'inline' }, cursor, 'aligned', '');
  assert.match(changeEnvironment(added.draft, cursor, 'none', ''), /调整/);
});

const tex = String.raw;
for (const [input, expectedSource, expectedMode] of [
  ['$x$', 'x', 'inline'],
  ['$$\r\nx\r\n$$', 'x', 'block'],
  [tex`\(x\)`, 'x', 'inline'],
  [tex`\[x\]`, 'x', 'block'],
  [tex`\begin{equation}x\end{equation}`, tex`\begin{equation}x\end{equation}`, 'block'],
  [tex`\( \text{\$} \)`, tex`\text{\$}`, 'inline'],
  [tex`\(x\) \(y\)`, undefined],
  ['$x$ $y$', undefined],
  ['$$$x$$$', undefined],
  ['   ', undefined],
  [tex`\[x\\]`, undefined],
  [tex`\(\)`, undefined],
])
  check('paste', input, () =>
    assert.deepEqual(
      readPastedFormula(input),
      expectedSource === undefined ? undefined : { source: expectedSource, mode: expectedMode },
    ),
  );
for (const [label, doc, expected] of [
  ['prose', '说明 $x$。', false],
  ['inline code', '说明 `$x$`。', true],
  ['multiline code', '说明 `示例\n$x$`。', true],
  ['HTML pre', '<pre>\n$x$\n</pre>', true],
  ['HTML comment', '<!--\n$x$\n-->', true],
  ['fence', '~~~\n$x$\n~~~', true],
  ['indented', '说明\n\n    $x$', true],
  ['nested fence', '> - ~~~\n>   $x$\n>   ~~~', true],
])
  check('Markdown guards', label, () => {
    const at = doc.indexOf('$x$');
    assert.equal(isInMarkdownCode(doc, at, at + 3), expected);
  });
for (const [text, at, formula, expected] of [
  ['Englishtext', 7, { source: 'x', mode: 'inline' }, /空格/],
  ['中文', 1, { source: ' x ', mode: 'inline' }, /空格/],
  ['中文', 1, { source: 'x\ny', mode: 'inline' }, /单行/],
  ['中文', 1, { source: 'x', mode: 'block' }, /空行/],
  ['- item\n\n- next', 7, { source: 'x', mode: 'block' }, /空行/],
  ['', 0, { source: '$$x$$', mode: 'block' }, /定界符/],
  ['', 0, { source: ' ', mode: 'inline' }, /请输入/],
])
  check('rejected write', `${text} [${at}] ${formula.source}`, () =>
    assert.match(planEdit(text, { start: at, end: at }, formula, '\n'), expected),
  );
check('configured macro', '\\LLdemo', () => render('\\LLdemo', false, { '\\LLdemo': '\\mathrm{Demo}' }));
check('display-only detection', 'align*', () => assert.ok(needsDisplayMode(tex`\begin{align*}x&=y\end{align*}`)));

const panelData = { categories: categories.map((category) => category.label), fixtures, fonts, sizes, colors };
await writeFile(new URL('qa-formula-catalog.json', dir), JSON.stringify(panelData, null, 2));
const report = {
  catalogEntries: items.length,
  uniqueTemplates: new Set(items.map(({ shortcut }) => identity(shortcut))).size,
  distinctLiteralTemplates: new Set(items.map(({ shortcut }) => shortcut.template)).size,
  counts,
  failures,
};
await writeFile(new URL('qa-formula-matrix-results.json', dir), JSON.stringify(report, null, 2));
const ledger = Object.values(counts).reduce(
  (sum, count) => ({ passed: sum.passed + count.passed, failed: sum.failed + count.failed }),
  { passed: 0, failed: 0 },
);
console.log(
  JSON.stringify({
    categories: categories.map(({ label }, i) => [label, items.filter((row) => row.categoryIndex === i).length]),
    entries: report.catalogEntries,
    uniqueTemplates: report.uniqueTemplates,
    ...ledger,
  }),
);
for (const failure of failures.slice(0, 30))
  console.log(failure.kind, failure.item, failure.detail.split('\n')[0]);
if (failures.length) process.exitCode = 1;
