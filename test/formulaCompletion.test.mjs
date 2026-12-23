import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findShortcuts } from '../webview/formulaCatalog.ts';
import { readSlashCompletion } from '../webview/formulaCompletion.ts';
import { fillShortcut, rebaseShortcutTabStop } from '../webview/formulaTools.ts';

test('reads a slash query at the caret without including surrounding formula text', () => {
  assert.deepEqual(readSlashCompletion('/', 1), { range: { start: 0, end: 1 }, query: '' });
  assert.deepEqual(readSlashCompletion('x+/分式+y', 5), { range: { start: 2, end: 5 }, query: '分式' });
  assert.deepEqual(readSlashCompletion('x\n/fr', 5), { range: { start: 2, end: 5 }, query: 'fr' });
  for (const source of ['x^/alpha', 'x_/alpha']) {
    assert.deepEqual(readSlashCompletion(source, source.length), {
      range: { start: 2, end: source.length }, query: 'alpha',
    });
  }
});

test('leaves division, escaped slashes and finished slash queries as formula text', () => {
  for (const source of ['a/b', 'a / b', String.raw`\/frac`, String.raw`x\_/b`, String.raw`x\^/b`, '/fr ', '/fr\n', '/fr/ac']) {
    assert.equal(readSlashCompletion(source, source.length), undefined, source);
  }
  assert.equal(readSlashCompletion('/frac', 0), undefined);
});

test('uses the template placeholder when replacing only a slash query', () => {
  const source = 'x + /frac + y';
  const { range, query } = readSlashCompletion(source, 9);
  const [{ shortcut }] = findShortcuts(query, 0);
  const edit = fillShortcut(source, range, shortcut, '');
  const result = source.slice(0, range.start) + edit.text + source.slice(range.end);
  assert.equal(result, String.raw`x + \frac{a}{b} + y`);
  assert.equal(result.slice(edit.selection.start, edit.selection.end), 'a');
  assert.equal(result.slice(edit.tabStop.next.start, edit.tabStop.next.end), 'b');

  for (const numerator of ['', '123', '{a}', 'a}']) {
    const updated = result.slice(0, edit.selection.start) + numerator + result.slice(edit.selection.end);
    const tabStop = rebaseShortcutTabStop(edit.tabStop, result, updated);
    assert.equal(updated.slice(tabStop.current.start, tabStop.current.end), numerator);
    assert.equal(updated.slice(tabStop.next.start, tabStop.next.end), 'b');
  }
  assert.equal(rebaseShortcutTabStop(edit.tabStop, result, source), undefined);
});
