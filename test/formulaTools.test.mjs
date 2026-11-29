import assert from 'node:assert/strict';
import { test } from 'node:test';
import katex from 'katex';
import { categories, colors, findShortcuts, fonts, sizes } from '../webview/formulaCatalog.ts';
import {
  changeEnvironment, changedSpan, environmentExamples, fillShortcut, hasEqnarray, normalizeColor, rebaseEnvironments,
} from '../webview/formulaTools.ts';

const tex = String.raw;
const render = (source, displayMode = false) =>
  katex.renderToString(source, { displayMode, trust: false, throwOnError: true, strict: 'error' });
const cursor = { start: 0, end: 0 };
const draft = (source = '', mode = 'inline') => ({ source, mode });

test('renders every shortcut for both insertion and its button preview', () => {
  for (const category of categories) {
    for (const group of category.groups) {
      for (const shortcut of group.shortcuts) {
        const { text } = fillShortcut('', cursor, shortcut);
        assert.doesNotThrow(() => render(text, Boolean(shortcut.block)), category.label + ' / ' + shortcut.label);
        if (!shortcut.block) {
          assert.doesNotThrow(() => render(text, true), category.label + ' / ' + shortcut.label + ' preview');
        }
      }
    }
  }
});

test('searches all formula categories by name, symbol and LaTeX command', () => {
  const matrixCategory = categories.findIndex(category => category.label === '数组矩阵');
  for (const [query, label] of [
    ['分数', '分式'], ['α', 'α'], [tex`\Alpha`, 'Α'], [tex`\frac`, '分式'],
    ['＼ｆｒａｃ', '分式'], ['方括号 矩阵', '方括号矩阵'],
    ['vmatrix', '行列式'], ['Vmatrix', '双竖线矩阵'],
  ]) {
    assert.equal(findShortcuts(query, matrixCategory)[0]?.shortcut.label, label, query);
  }
  assert.equal(findShortcuts(' ', matrixCategory)[0]?.shortcut.label, '圆括号矩阵');
  assert.deepEqual(findShortcuts(tex`\Alpha`, matrixCategory).map(({ shortcut }) => shortcut.template), [tex`\Alpha`]);
  assert.deepEqual(findShortcuts('没有这个公式', matrixCategory), []);
});

test('keeps formula variants while removing cross-category duplicates from search results', () => {
  const fractions = findShortcuts(tex`\frac`, 0);
  assert.equal(fractions.filter(({ shortcut }) => shortcut.template === tex`\frac{□}{b}`).length, 1);
  const matrices = findShortcuts('矩阵', 0);
  assert.equal(matrices.filter(({ shortcut }) => shortcut.template.includes(tex`\begin{pmatrix}`)).length, 1);
  assert.ok(matrices.some(({ shortcut }) => shortcut.label === '方括号矩阵'));
  assert.ok(matrices.every(({ group }) => group === '矩阵' || group === undefined));
});

test('fills a template with the current selection and keeps compound input', () => {
  const source = tex`z+x+1+\$2`;
  assert.deepEqual(fillShortcut(source, { start: 2, end: 5 }, { template: tex`\sqrt{□}` }), {
    text: tex`\sqrt{x+1}`, selection: { start: 8, end: 11 },
  });
  assert.equal(fillShortcut(source, { start: 6, end: source.length }, { template: tex`\frac{□}{b}` }).text,
    tex`\frac{\$2}{b}`);
  const fraction = fillShortcut('', cursor, { template: tex`\frac{□}{b}`, example: 'a' });
  assert.equal(fraction.text.slice(fraction.selection.start, fraction.selection.end), 'a');
});

test('separates control words from adjacent letters without leaving trailing source spaces', () => {
  const greek = { template: tex`\alpha` };
  assert.equal(fillShortcut('xyz', { start: 1, end: 1 }, greek).text, tex`\alpha `);
  assert.equal(fillShortcut('xyz', { start: 3, end: 3 }, greek).text, tex`\alpha`);
  assert.equal(fillShortcut(tex`\beta`, { start: 5, end: 5 }, { template: 'x^{□}' }).text, ' x^{x}');
  assert.equal(fillShortcut(tex`\\beta`, { start: 6, end: 6 }, { template: 'x' }).text, 'x');
});

test('provides renderable examples for all environments', () => {
  for (const name of Object.keys(environmentExamples)) {
    const result = changeEnvironment(draft(), cursor, name, 'lr');
    assert.equal(result.draft.mode, 'block');
    assert.doesNotThrow(() => render(result.draft.source, true), name);
    assert.equal(result.draft.source.slice(result.selection.start, result.selection.end), 'x', name);
  }
  assert.doesNotThrow(() => render(changeEnvironment(draft(), cursor, 'array', 'l').draft.source, true));
  const threeColumns = changeEnvironment(draft(), cursor, 'array', 'lcr').draft.source;
  assert.match(threeColumns, /x & x_\{2\} & x_\{3\}/);
  assert.doesNotThrow(() => render(threeColumns, true));
});

test('validates columns without counting nested matrices, escaped tokens or comments', () => {
  const source = tex`\begin{pmatrix}a&b\\c&d\end{pmatrix} & t`;
  const result = changeEnvironment(draft(source), cursor, 'array', 'lr');
  assert.equal(result.draft.mode, 'inline');
  assert.doesNotThrow(() => render(result.draft.source));
  const commented = 'x % & \\\\ in comment\n & y';
  assert.doesNotThrow(() => render(changeEnvironment(draft(commented), cursor, 'array', 'lr').draft.source, true));
  assert.match(changeEnvironment(draft('a & b & c'), cursor, 'cases', ''), /列数/);
  assert.match(changeEnvironment(draft('a & b'), cursor, 'array', 'c'), /列数/);
  assert.match(changeEnvironment(draft('x'), cursor, 'array', '{c}'), /列对齐/);
  assert.match(changeEnvironment(draft('a & b'), cursor, 'gathered', ''), /列数/);
});

test('switches an outer environment and only removes wrappers added by the toolbar', () => {
  const original = draft(tex`\begin{align}a &= b\\c &= d\end{align}`, 'block');
  assert.match(changeEnvironment(original, cursor, 'none', ''), /环境工具/);
  const changed = changeEnvironment(original, cursor, 'aligned', '');
  assert.equal(changed.draft.source, tex`\begin{aligned}a &= b\\c &= d\end{aligned}`);
  assert.match(changeEnvironment(changed.draft, cursor, 'none', ''), /分行或对齐/);

  const wrapped = changeEnvironment(draft('x+y'), { start: 0, end: 1 }, 'aligned', '');
  assert.equal(wrapped.draft.source, tex`\begin{aligned}x\end{aligned}+y`);
  const before = wrapped.draft.source;
  const after = 'z+' + before.replace('}x', '}10x');
  const prefix = changedSpan(before, 'z+' + before);
  const middle = changedSpan('z+' + before, after);
  const withPrefix = rebaseEnvironments(wrapped.draft.environments, prefix, prefix.replacementLength);
  const environments = rebaseEnvironments(withPrefix, middle, middle.replacementLength);
  const range = environments[0];
  const unwrapped = changeEnvironment({ ...wrapped.draft, source: after, environments }, range, 'none', '');
  assert.equal(unwrapped.draft.source, 'z+10x+y');
  assert.equal(unwrapped.draft.environments.length, 0);
});

test('rebases following environments when an empty environment receives an example', () => {
  const first = changeEnvironment(draft('x+y'), { start: 0, end: 1 }, 'aligned', '').draft;
  const before = changeEnvironment(first, { start: first.source.length - 1, end: first.source.length }, 'aligned', '').draft;
  const cleared = before.source.replace('}x\\end', '}\\end');
  const deletion = changedSpan(before.source, cleared);
  const environments = rebaseEnvironments(before.environments, deletion, deletion.replacementLength);
  const changed = changeEnvironment({ ...before, source: cleared, environments }, environments[0], 'gathered', '').draft;
  const later = changed.environments.find(item => changed.source.slice(item.start, item.end) ===
    tex`\begin{aligned}y\end{aligned}`);
  assert.ok(later, 'The following wrapper must move by the full replacement length');
  const removed = changeEnvironment(changed, later, 'none', '');
  assert.equal(removed.draft.source, changed.source.slice(0, later.start) + 'y');
});

test('keeps nested ownership when adding and removing an outer environment', () => {
  const inner = changeEnvironment(draft('x+y'), { start: 0, end: 1 }, 'aligned', '').draft;
  const outer = changeEnvironment(inner, cursor, 'gathered', '').draft;
  assert.equal(outer.environments.length, 2);
  const unwrapped = changeEnvironment(outer, cursor, 'none', '').draft;
  assert.deepEqual(unwrapped.source, inner.source);
  assert.deepEqual(unwrapped.environments, inner.environments);
  assert.equal(changeEnvironment(unwrapped, unwrapped.environments[0], 'none', '').draft.source, 'x+y');
});

test('removes the explicitly selected inner wrapper created after its parent', () => {
  const outer = changeEnvironment(draft('x+y'), cursor, 'gathered', '');
  const start = outer.selection.start;
  const nested = changeEnvironment(outer.draft, { start, end: start + 1 }, 'aligned', '').draft;
  const inner = nested.environments.find(item => item.opening === tex`\begin{aligned}`);
  assert.ok(inner);
  const unwrapped = changeEnvironment(nested, inner, 'none', '').draft;
  assert.deepEqual(unwrapped, outer.draft);
});

test('recognizes active eqnarray environments and ignores verbatim examples and comments', () => {
  assert.equal(hasEqnarray(tex`\begin{eqnarray*}a&=&b\end{eqnarray*}`), true);
  assert.equal(hasEqnarray(tex`\verb|\begin{eqnarray}| % \begin{eqnarray}`), false);
});

test('parses RGB safely and renders every style with a confined scope', () => {
  for (const input of ['#3366cc', '3366cc', '51, 102, 204']) assert.equal(normalizeColor(input), '#3366CC');
  for (const input of ['#123', '256,0,0', '1,-1,1', '1.5,0,0', '#aabbcc}{x}']) assert.equal(normalizeColor(input), undefined);
  for (const [, command, example] of fonts) assert.doesNotThrow(() => render('\\' + command + '{' + example + '}+y'));
  for (const [, command] of sizes) assert.doesNotThrow(() => render('{\\' + command + ' x}+y'));
  for (const [, color] of colors) {
    const html = render('\\textcolor{' + color + '}{x}+y');
    assert.match(html, /<\/mstyle><mo>\+<\/mo><mi>y<\/mi>/);
  }
});
