import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const cache = dirname(fileURLToPath(import.meta.url));
const root = resolve(cache, '..');
await mkdir(join(root, 'out'), { recursive: true });
const run = await mkdtemp(join(root, 'out', 'ui-'));
const panel = await readFile(join(root, 'src', 'panel.ts'), 'utf8');
const body = panel.match(/<body>[\s\S]+?(?=<\/body>)/)[0].replace(/<script nonce=[^\n]+<\/script>/, '');
const asset = (file) => pathToFileURL(join(root, 'dist', 'webview', file)).href;
const fixture = join(run, 'panel.html');
await writeFile(
  fixture,
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="' +
    asset('katex.min.css') +
    '">' +
    '<link rel="stylesheet" href="' +
    asset('styles.css') +
    '">' +
    '<style>:root{--vscode-editor-foreground:#ccc;--vscode-editor-background:#1f1f1f;' +
    '--vscode-font-size:13px;--vscode-font-family:Segoe UI,sans-serif;--vscode-editor-font-size:14px;' +
    '--vscode-editor-font-family:Consolas,monospace;--vscode-input-background:#313131;' +
    '--vscode-input-foreground:#ccc;--vscode-input-border:#444;--vscode-editorWidget-background:#252526;' +
    '--vscode-editorSuggestWidget-background:#252526;--vscode-editorSuggestWidget-selectedBackground:#04395e;' +
    '--vscode-editorSuggestWidget-selectedForeground:#fff;--vscode-descriptionForeground:#aaa;}</style></head>' +
    body +
    '<script src="' +
    asset('main.js') +
    '" defer></script></body></html>',
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  chromiumSandbox: true,
  timeout: 60000,
});
const context = await browser.newContext({ viewport: { width: 650, height: 690 } });
await context.setOffline(true);
let passes = 0;
let failures = 0;
async function test(name, check) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(fixture).href);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await page.evaluate(() =>
      window.postMessage(
        {
          type: 'state',
          initial: null,
          busy: false,
          target: { file: 'qa.md', line: 1, replace: false, mathEnabled: true, macros: {} },
        },
        '*',
      ),
    );
    const source = page.locator('#source');
    const popup = page.locator('#formula-completion');
    const active = popup.locator('[aria-selected=true]');
    await page.waitForFunction(() => document.activeElement?.id === 'source');
    await check(page, source, popup, active);
    assert.deepEqual(errors, []);
    passes++;
    console.log('PASS ' + name);
  } catch (error) {
    failures++;
    console.log('FAIL ' + name + ' ' + error.message);
  } finally {
    await page.close();
  }
}
try {
  await context.addInitScript(() => {
    window.messages = [];
    window.acquireVsCodeApi = () => ({
      getState: () => undefined,
      setState: (draft) => {
        window.draft = draft;
      },
      postMessage: (message) => window.messages.push(message),
    });
  });
  await test('completion navigation, IME and picker', async (page, source, popup, selected) => {
    const setSource = async (text = '', caret = text.length) => {
      await source.fill(text);
      await source.evaluate((input, position) => input.setSelectionRange(position, position), caret);
    };
    const focusId = () => page.evaluate(() => document.activeElement.id);
    const selection = () =>
      source.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd));

    await page.keyboard.type('/');
    await popup.waitFor({ state: 'visible' });
    assert.match(await selected.textContent(), /上标/);
    await page.keyboard.press('ArrowDown');
    assert.match(await selected.textContent(), /下标/);
    await page.keyboard.press('ArrowUp');
    assert.match(await selected.textContent(), /上标/);
    assert.equal(await focusId(), 'source');
    await page.screenshot({ path: join(run, 'completion.png') });
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await source.inputValue(), '/');
    assert.equal(
      await page.evaluate(() => window.messages.filter((message) => message.type === 'cancel').length),
      0,
    );
    await page.keyboard.press('Escape');
    assert.equal(
      await page.evaluate(() => window.messages.filter((message) => message.type === 'cancel').length),
      1,
    );
    console.log('PASS slash, arrow navigation and two-stage Escape');

    await setSource('x +  + y', 4);
    await page.keyboard.type('/frac');
    assert.match(await selected.textContent(), /分式/);
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), 'x + \\frac{a}{b} + y');
    assert.equal(await selection(), 'a');
    assert.ok(await page.evaluate(async () => (await document.fonts.load('16px KaTeX_Main', 'x')).length > 0));
    assert.equal(await focusId(), 'source');
    await popup.waitFor({ state: 'hidden' });
    console.log('PASS native Tab preserves surrounding text and selects placeholder');

    for (const division of ['a/b', 'a / b']) {
      await setSource();
      await page.keyboard.type(division);
      await popup.waitFor({ state: 'hidden' });
      await page.keyboard.press('Tab');
      assert.notEqual(await focusId(), 'source');
      assert.equal(await source.inputValue(), division);
    }
    await setSource();
    await page.keyboard.insertText('/frac');
    await popup.waitFor({ state: 'hidden' });
    await page.keyboard.press('Tab');
    assert.notEqual(await focusId(), 'source');
    console.log('PASS ordinary division and whole-string insertion retain regular Tab');

    await setSource();
    await page.keyboard.type('/frac');
    await page.keyboard.press('ArrowLeft');
    await popup.waitFor({ state: 'hidden' });
    await page.keyboard.press('Tab');
    assert.notEqual(await focusId(), 'source');
    assert.equal(await source.inputValue(), '/frac');
    console.log('PASS moving the caret closes the previous completion');

    await setSource();
    await page.keyboard.type('/sqrt');
    await popup.getByRole('option', { name: /根号/ }).first().click();
    assert.equal(await source.inputValue(), '\\sqrt{a}');
    assert.equal(await selection(), 'a');
    assert.equal(await focusId(), 'source');
    console.log('PASS mouse selection keeps focus in the source');

    await setSource();
    await page.keyboard.type('/cases');
    await page.keyboard.press('Tab');
    assert.match(await source.inputValue(), /\\begin\{cases\}/);
    assert.equal(await page.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
    assert.equal(await selection(), 'x');
    console.log('PASS multiline shortcuts switch to block mode');

    await setSource();
    await page.keyboard.type('/');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'fen', selectionStart: 3, selectionEnd: 3 });
    await popup.waitFor({ state: 'hidden' });
    const imeOwnsTab = await source.evaluate((input) =>
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', isComposing: true, bubbles: true, cancelable: true }),
      ),
    );
    assert.equal(imeOwnsTab, true);
    await cdp.send('Input.insertText', { text: '分式' });
    await popup.waitFor({ state: 'visible' });
    assert.match(await selected.textContent(), /分式/);
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), '\\frac{a}{b}');
    console.log('PASS IME composition leaves Tab to the input method and filters after committing Chinese');

    await page.locator('[data-mode=inline]').click();
    await setSource('x+1');
    await source.selectText();
    await page.locator('#open-formula-picker').click();
    await page.locator('#template-search').fill('sqrt');
    await page.keyboard.press('Enter');
    assert.equal(await source.inputValue(), '\\sqrt{x+1}');
    await page.keyboard.press('Control+Enter');
    assert.deepEqual(
      await page.evaluate(() => window.messages.filter((message) => message.type === 'submit').at(-1)?.formula),
      { source: '\\sqrt{x+1}', mode: 'inline' },
    );
  });
  await test('no matches hide candidates; Backspace restores the correct candidate', async (page, source, popup, active) => {
    await page.keyboard.type('/fraczzzz');
    assert.equal(await popup.isVisible(), false);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    assert.match(await active.textContent(), /分式/);
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), '\\frac{a}{b}');
  });
  await test('no matches keep Tab navigation and text intact', async (page, source, popup) => {
    await page.keyboard.type('/zzzz');
    assert.equal(await page.locator('#completion-empty').isVisible(), true);
    assert.equal(await popup.isVisible(), false);
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), '/zzzz');
    assert.notEqual(await page.evaluate(() => document.activeElement.id), 'source');
  });
  await test('Shift+Tab keeps native backward focus traversal', async (page, source, popup) => {
    await page.keyboard.type('/frac');
    assert.equal(await popup.isVisible(), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await popup.isVisible(), false);
    assert.equal(await source.inputValue(), '/frac');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'source-zoom');
  });
  await test('inline command preserves following ASCII letters', async (page, source) => {
    await page.keyboard.type('u + y');
    await source.evaluate((input) => input.setSelectionRange(4, 4));
    await page.keyboard.type('/alpha');
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), 'u + \\alpha y');
  });
  await test('Undo restores the single accepted suggestion', async (page, source) => {
    await page.keyboard.type('/frac');
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), '\\frac{a}{b}');
    await page.keyboard.press('Control+z');
    assert.equal(await source.inputValue(), '/frac');
  });
  await test('Undo after completion inside existing source preserves surrounding text and query', async (page, source) => {
    await page.keyboard.type('x +  + y');
    await source.evaluate((input) => input.setSelectionRange(4, 4));
    await page.keyboard.type('/frac');
    assert.equal(await source.inputValue(), 'x + /frac + y');
    await page.keyboard.press('Tab');
    assert.equal(await source.inputValue(), 'x + \\frac{a}{b} + y');
    await page.keyboard.press('Control+z');
    assert.equal(await source.inputValue(), 'x + /frac + y');
  });
  await test('first candidate is immediately visible at the lower edge of a short viewport', async (page, source, popup, active) => {
    await page.setViewportSize({ width: 400, height: 300 });
    await source.scrollIntoViewIfNeeded();
    await page.keyboard.type('/');
    await popup.waitFor({ state: 'visible' });
    const metrics = await active.evaluate((el) => {
      const textBox = document.getElementById('source').getBoundingClientRect();
      const row = el.getBoundingClientRect();
      return {
        editorTop: Math.round(textBox.top),
        editorBottom: Math.round(textBox.bottom),
        firstRowTop: Math.round(row.top),
        viewportHeight: innerHeight,
      };
    });
    if (metrics.firstRowTop >= metrics.viewportHeight) {
      await page.screenshot({ path: join(run, 'short-viewport.png') });
      console.log('LAYOUT ' + JSON.stringify(metrics) + ' ' + join(run, 'short-viewport.png'));
    }
    assert.ok(metrics.firstRowTop < metrics.viewportHeight, JSON.stringify(metrics));
  });
  await test('history keeps environment ownership, selection, mode and redo across tools', async (page, source) => {
    await page.keyboard.type('x');
    await source.selectText();
    await page.locator('#environment').selectOption('align');
    await page.locator('#apply-environment').click();
    const wrapped = await source.inputValue();
    assert.match(wrapped, /\\begin\{align/);
    await page.locator('#quick-templates button').last().click();
    const nested = await source.inputValue();
    assert.match(nested, /\\sqrt\{x\}/);
    const selected = () => source.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd));
    await source.press('Control+z');
    assert.equal(await source.inputValue(), wrapped);
    assert.equal(await selected(), 'x');
    await source.press('Control+z');
    assert.equal(await source.inputValue(), 'x');
    assert.equal(await selected(), 'x');
    assert.equal(await page.locator('[data-mode=inline]').getAttribute('aria-pressed'), 'true');
    await source.press('Control+y');
    assert.equal(await page.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
    await source.press('Control+y');
    assert.equal(await source.inputValue(), nested);
    assert.equal(await selected(), 'x');
    await page.locator('#environment').selectOption('none');
    await page.locator('#apply-environment').click();
    assert.equal(await source.inputValue(), '\\sqrt{x}');
  });
  await test('IME owns Enter, Escape and Tab in the source, picker and toolbar', async (page, source) => {
    await page.keyboard.type('/frac');
    const checkKeys = async (field) => {
      const allowed = await field.evaluate((input) => {
        input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        const result = ['Escape', 'Enter', 'Tab'].every((key) =>
          input.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              ctrlKey: key === 'Enter',
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
        input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        return result;
      });
      assert.equal(allowed, true);
    };
    await checkKeys(source);
    await page.locator('#open-formula-picker').click();
    await checkKeys(page.locator('#template-search'));
    await page.keyboard.press('Escape');
    await page.locator('#math-color').selectOption('custom');
    await checkKeys(page.locator('#color-value'));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#custom-color').isVisible(), false);
    assert.equal(await source.inputValue(), '/frac');
    assert.deepEqual(await page.evaluate(() => window.messages.map((m) => m.type)), ['ready']);
  });
  console.log('Extended browser checks: ' + passes + ' passed, ' + failures + ' failed.');
  if (failures) process.exitCode = 1;
} finally {
  await browser.close();
}
