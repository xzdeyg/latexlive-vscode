import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { chmod, mkdir, readdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const vscode =
  process.env.VSCODE_EXE || join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe');
const installDir = dirname(vscode);
const versionDirs = (await readdir(installDir)).filter((name) => /^[\da-f]{10}$/.test(name));
const cli = process.env.VSCODE_CLI || join(installDir, versionDirs[0] ?? '', 'resources', 'app', 'out', 'cli.js');
const vsix = process.argv[2];
const previous = process.argv[3];
assert.ok(vsix, 'Pass the VSIX to install and optionally the previous VSIX to upgrade from');
const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const root = await mkdtemp(resolve('out', 'qa', 'host-'));
const userData = join(root, 'profile');
const extensions = join(root, 'extensions');
const notes = join(root, 'notes');
const catalog = JSON.parse(await readFile('out/qa/qa-formula-catalog.json', 'utf8'));
const nativeIme = process.env.LATEXLIVE_QA_NATIVE_IME === '1';
const theme = process.env.LATEXLIVE_QA_THEME || 'Dark Modern';
const mathEnabled = process.env.LATEXLIVE_QA_MARKDOWN_MATH !== 'off';
const displayFixtures = catalog.fixtures
  .map((item, index) =>
    [
      `### llqa-${index + 1}`,
      '',
      item.mode === 'block' ? `$$\n${item.latex}\n$$` : `测试 $${item.latex}$。`,
      '',
      '',
    ].join('\n'),
  )
  .join('');
await mkdir(join(userData, 'User'), { recursive: true });
await mkdir(extensions);
await mkdir(notes);
await writeFile(
  join(userData, 'User', 'settings.json'),
  JSON.stringify({
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'workbench.startupEditor': 'none',
    'window.dialogStyle': 'custom',
    'files.autoSave': 'off',
    'editor.accessibilitySupport': 'off',
    'markdown.math.enabled': mathEnabled,
    'markdown.math.macros': { '\\LLdemo': '\\mathrm{Demo}' },
    'workbench.colorTheme': theme,
    'window.title': nativeIme ? 'LaTeXLive IME QA' : undefined,
  }),
);
await writeFile(
  join(userData, 'User', 'keybindings.json'),
  JSON.stringify([{ key: 'f9', command: 'workbench.action.files.setActiveEditorReadonlyInSession' }]),
);
const fixtures = {
  'chinese.md': '前后。\n',
  'both.md': '原文。\n',
  'nested.md': '$x+(y)$。\n',
  'table.md': '| Name | Value |\n|---|---|\n| a | \x60 |\n| b | \x60$x$\x60 |',
  'recover.md': '恢复目标。\n',
  'insert.md': '正文。\n\n下一段。\n',
  'replace.md': '🙂 $x$ 和 $x$。\n',
  'block.md': '起始段落。\r\n\r\n下一段。\r\n',
  'cancel.md': '原笔记。\n',
  'guard.md': '~~~\ncode\n~~~\n\n    $x$\n',
  'stale.md': '旧正文。\n',
  'cross.md': '原文档。\n',
  'other.md': '另一篇笔记。\n',
  'closed.md': '关掉它。\n',
  'readonly.md': '只读目标。\n',
  'readonlyFile.md': '只读文件。\n',
  'text.txt': 'plain text\n',
  'catalog-lf.md': displayFixtures,
  'catalog-crlf.md': displayFixtures.replaceAll('\n', '\r\n'),
  'switch-a.md': '甲笔记。\n',
  'switch-b.md': '$b$ 是乙笔记的公式。\n',
  'multiline-code.md': '示例 `第一行\n$x$` 后面是正文。\n',
  'html-pre.md': '<pre>\n$x$\n</pre>\n',
  'html-comment.md': '<!--\n$x$\n-->\n',
  'reject-block.md': '段落正文。\n',
  'theme.md': '主题验证。\n',
};
for (const [name, text] of Object.entries(fixtures)) await writeFile(join(notes, name), text);

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
await new Promise((resolve) => server.close(resolve));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VSCODE_DEV;
const profileArgs = [`--user-data-dir=${userData}`, `--extensions-dir=${extensions}`];
async function runCli(...args) {
  const result = await promisify(execFile)(vscode, [cli, ...profileArgs, ...args], {
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 60000,
    windowsHide: true,
  });
  return result.stdout.trim();
}
console.log('VS Code', await runCli('--version'));
const id = manifest.publisher + '.' + manifest.name + '@';
for (const file of [previous, vsix].filter(Boolean)) {
  console.log(await runCli('--install-extension', resolve(file), '--force'));
  const installed = (await runCli('--list-extensions', '--show-versions'))
    .split(/\r?\n/)
    .find((line) => line.startsWith(id));
  assert.ok(installed, 'Expected installed extension ' + id);
  if (file === vsix) assert.equal(installed, id + manifest.version);
  else assert.notEqual(installed, id + manifest.version);
  console.log(installed);
}
const app = spawn(
  vscode,
  [
    ...profileArgs,
    '--disable-updates',
    '--disable-telemetry',
    '--disable-extension=github.copilot',
    '--remote-debugging-port=' + port,
    '--remote-debugging-address=127.0.0.1',
    '--new-window',
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-workspace-trust',
    '--locale=en',
    '--proxy-server=http://127.0.0.1:9',
    notes,
  ],
  { env, windowsHide: !nativeIme, stdio: ['ignore', 'ignore', 'pipe'] },
);
app.on('error', (error) => console.error(error));
const hostErrors = [];
app.stderr.on('data', (data) => hostErrors.push(String(data)));
const watchdog = setTimeout(() => {
  console.error('VS Code QA exceeded the desktop test time limit. Results directory: ' + root);
  if (app.exitCode === null) app.kill();
  process.exit(1);
}, 300000);

let browser;
let page;
let failures = 0;
let passed = 0;
const scenarioResults = [];
try {
  const endpoint = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 75; attempt++) {
    if ((await fetch(endpoint + '/json/version').catch(() => null))?.ok) break;
    assert.equal(app.exitCode, null, hostErrors.join(''));
    await sleep(200);
  }
  browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 });
  const context = browser.contexts()[0];
  const offline = process.env.LATEXLIVE_QA_OFFLINE === '1';
  if (offline) await context.setOffline(true);
  for (let attempt = 0; attempt < 75; attempt++) {
    page = context.pages().find((candidate) => candidate.url().includes('workbench'));
    if (page) break;
    await sleep(200);
  }
  assert.ok(page, 'VS Code workbench target');
  page.setDefaultTimeout(10000);
  await page.locator('.monaco-workbench').waitFor();
  const key = page.keyboard;
  const panelTab = page.getByRole('tab', { name: /LaTeX 公式/ });
  const quick = page.locator('.quick-input-widget input');
  const noteTab = (name) => page.locator(`.tab[data-resource-name="${name}"]`).first();
  const text = (name) => readFile(join(notes, name), 'utf8');

  async function check(name, run) {
    if (nativeIme !== (name === 'Windows IME')) return;
    if (process.env.LATEXLIVE_QA_FILTER && !new RegExp(process.env.LATEXLIVE_QA_FILTER).test(name)) return;
    try {
      await run();
      passed++;
      scenarioResults.push({ name, passed: true });
      console.log('PASS ' + name);
    } catch (error) {
      failures++;
      scenarioResults.push({ name, passed: false, detail: error.message.split('\nCall log:')[0] });
      console.error('FAIL ' + name, error.message.split('\n').slice(0, 6).join('\n'));
      if (await panelTab.count()) {
        const frame = page.frames().find((frame) => frame.url().includes('index.html'));
        console.error('  active tabs', await page.getByRole('tab').allTextContents(), frame?.url().split('?')[0]);
      }
    } finally {
      if (await panelTab.count())
        await panelTab
          .getByRole('button', { name: /^Close/ })
          .click()
          .catch(() => {});
      await key.press('Escape');
    }
  }
  async function openNote(name) {
    const existing = noteTab(name);
    if (await existing.count()) {
      await existing.click();
    } else {
      await key.press('Control+p');
      await quick.fill(name);
      const exactName = new RegExp('^' + name.replaceAll('.', '\\.') + '$');
      const row = page
        .locator('.quick-input-list .monaco-list-row')
        .filter({
          has: page.locator('.label-name').filter({ hasText: exactName }),
        })
        .first();
      await row.click();
    }
    await existing.waitFor();
    await page
      .locator('.editor-group-container.active .monaco-editor .view-line')
      .first()
      .click({ position: { x: 22, y: 9 }, force: true });
    await key.press('Control+Home');
  }
  async function command(name) {
    await key.press('F1');
    await quick.fill('>' + name);
    await page.locator('.quick-input-list .monaco-list-row').filter({ hasText: name }).first().click();
  }
  async function chord() {
    await key.press('Control+k');
    await key.press('Control+m');
  }
  async function frameWith(selector) {
    for (let attempt = 0; attempt < 65; attempt++) {
      for (const frame of page.frames()) {
        if (
          await frame
            .locator(selector)
            .count()
            .catch(() => 0)
        )
          return frame;
      }
      await sleep(100);
    }
    throw new Error('Missing frame with ' + selector);
  }
  async function panelFor(name, open = chord) {
    await open();
    await panelTab.waitFor();
    const panel = await frameWith('#source');
    await panel.locator('#target').filter({ hasText: name }).waitFor();
    return panel;
  }
  async function closeAndSave(name, expected) {
    await panelTab.waitFor({ state: 'detached' });
    await key.press('Control+s');
    // A save may truncate the file between two reads. Assert the actual
    // observation that satisfied the wait, not a subsequent in-flight read.
    let saved;
    for (let attempt = 0; attempt < 50; attempt++) {
      saved = await text(name);
      if (saved === expected) return;
      await sleep(100);
    }
    assert.equal(saved, expected);
  }

  // VS Code can forward undo to the Webview asynchronously. Send exactly
  // one shortcut and wait for the native value change before asserting.
  async function history(source, key) {
    const before = await source.inputValue();
    await source.press(key);
    for (let i = 0; i < 40; i++) {
      if ((await source.inputValue()) !== before) return;
      await sleep(50);
    }
    assert.fail(key + ' did not change the source: ' + before);
  }

  await check('Windows IME', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    console.log('请在源码框输入半角 /，再用 Windows 中文输入法选中“分式”。');
    // IMEs may commit with a separate input event and an empty compositionend.data.
    await panel.waitForFunction(() => document.querySelector('#source').value === '/分式',
      undefined, { timeout: 240000 });
    assert.equal(await source.inputValue(), '/分式');
    await panel.locator('#source-completions [aria-selected=true]').filter({ hasText: '分式' }).waitFor();
    await source.press('Tab');
    assert.equal(await source.inputValue(), '\\frac{a}{b}');
    await source.press('Control+Enter');
    await closeAndSave(name, '$\\frac{a}{b}$' + fixtures[name]);
    await key.press('Control+z');
    await closeAndSave(name, fixtures[name]);
  });

  await check('catalog picker thumbnails, inserted source and live preview for all entries', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const ui = [];
    for (const [categoryIndex, category] of catalog.categories.entries()) {
      const rows = catalog.fixtures.filter((item) => item.categoryIndex === categoryIndex);
      const observed = await panel.evaluate(
        ({ rows, categoryIndex }) => {
          const source = document.getElementById('source');
          const dialog = document.getElementById('formula-picker');
          const picker = document.getElementById('open-formula-picker');
          const categories = document.querySelectorAll('#template-categories button');
          const inline = document.querySelector('[data-mode=inline]');
          const preview = document.getElementById('preview');
          const feedback = document.getElementById('feedback');
          const submit = document.getElementById('submit');
          picker.click();
          categories[categoryIndex].click();
          const options = Array.from(document.querySelectorAll('#template-results [role=option]'));
          dialog.close();
          const fill = (text) => {
            source.focus();
            source.value = text;
            source.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
            source.setSelectionRange(0, text.length);
          };
          const results = rows.map((item, index) => {
            const option = options[index];
            const errors = [];
            if (!option) return { label: item.label, errors: ['Missing picker item'] };
            if (option.querySelector('.template-label')?.textContent !== item.label) errors.push('Label mismatch');
            if (!option.querySelector('.katex') || option.querySelector('.katex-error'))
              errors.push('Thumbnail did not render');
            for (const [seed, latex] of [
              ['', item.latex],
              ['u+v', item.compoundLatex],
            ]) {
              if (latex === null) continue;
              inline.click();
              fill(seed);
              picker.focus();
              if (!dialog.open) dialog.showModal();
              option.click();
              if (dialog.open) errors.push('Picker stayed open after selection');
              if (source.value !== latex)
                errors.push('Unexpected source for selection ' + seed + ': ' + source.value);
              const selected = source.value.slice(source.selectionStart, source.selectionEnd);
              if (selected !== (seed || item.selected)) errors.push('Unexpected placeholder ' + selected);
              const mode = document.querySelector('[data-mode][aria-pressed=true]')?.dataset.mode;
              if (mode !== item.mode) errors.push('Unexpected mode ' + mode);
              if (!preview.querySelector('.katex') || preview.querySelector('.katex-error') || submit.disabled) {
                errors.push('Live render unavailable: ' + feedback.textContent);
              }
            }
            return { label: item.label, errors };
          });
          if (dialog.open) dialog.close();
          return { optionCount: options.length, results };
        },
        { rows, categoryIndex },
      );
      if (observed.optionCount !== rows.length)
        observed.results.push({ label: category, errors: ['Wrong option count'] });
      const failures = observed.results.filter((result) => result.errors.length);
      console.log(`CATALOG ${category}: ${rows.length} items, ${failures.length} with errors`);
      ui.push({ category, ...observed });
    }
    await writeFile(join(root, 'catalog-picker-results.json'), JSON.stringify(ui, null, 2));
    assert.deepEqual(
      ui.flatMap((category) => category.results.filter((item) => item.errors.length)).slice(0, 12),
      [],
    );
  });

  for (const name of ['catalog-lf.md', 'catalog-crlf.md']) {
    await check(`built-in Markdown preview for every formula in ${name}`, async () => {
      await openNote(name);
      await command('Markdown: Open Preview to the Side');
      const preview = await frameWith(`h3[id="llqa-${catalog.fixtures.length}"]`);
      const errors = await preview.evaluate(
        (fixtures) =>
          fixtures.flatMap((item, index) => {
            const id = `llqa-${index + 1}`;
            const heading = document.getElementById(id);
            const strip = heading?.nextElementSibling;
            if (!strip) return [{ id, label: item.label, error: 'Missing Markdown preview entry' }];
            const katex = strip.matches('.katex') ? strip : strip.querySelector('.katex');
            if (!katex || strip.querySelector('.katex-error'))
              return [{ id, label: item.label, error: strip.textContent }];
            const mode = katex.closest('.katex-display') ? 'block' : 'inline';
            return mode === item.mode ? [] : [{ id, label: item.label, error: `Unexpected ${mode} mode` }];
          }),
        catalog.fixtures,
      );
      console.log(`MARKDOWN ${name}: ${catalog.fixtures.length} items, ${errors.length} with errors`);
      await writeFile(
        join(root, name + '.results.json'),
        JSON.stringify({ tested: catalog.fixtures.length, errors }, null, 2),
      );
      assert.deepEqual(errors.slice(0, 12), []);
      await key.press('Control+w');
    });
  }

  await check('all toolbar fonts, sizes, colors and environments in the VS Code panel', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const errors = await panel.evaluate(({ fonts, sizes, colors }) => {
      const source = document.getElementById('source');
      const preview = document.getElementById('preview');
      const feedback = document.getElementById('feedback');
      const errors = [];
      const select = (id, value) => {
        const control = document.getElementById(id);
        control.value = value;
        control.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const record = (label, expected) => {
        if (source.value !== expected || !preview.querySelector('.katex') || feedback.textContent) {
          errors.push({ label, value: source.value, expected, feedback: feedback.textContent });
        }
      };
      const fill = (value, selected = 0) => {
        document.querySelector('[data-mode=inline]').click();
        source.value = value;
        source.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
        source.setSelectionRange(0, selected);
      };
      for (const [label, value, example] of fonts) {
        fill(example + '+y', example.length);
        select('math-font', value);
        record(label, `\\${value}{${example}}+y`);
      }
      for (const [label, value] of sizes) {
        fill('x+y', 1);
        select('math-size', value);
        record(label, `{\\${value} x}+y`);
      }
      for (const [label, value] of colors) {
        fill('x+y', 1);
        select('math-color', value);
        record(label, `\\textcolor{${value}}{x}+y`);
      }
      for (const value of ['align', 'aligned', 'gathered', 'cases', 'split', 'array']) {
        fill('');
        select('environment', value);
        document.getElementById('apply-environment').click();
        if (
          !source.value.includes(`\\begin{${value}`) ||
          !preview.querySelector('.katex-display') ||
          feedback.textContent
        ) {
          errors.push({ label: value, value: source.value, feedback: feedback.textContent });
        }
      }
      return errors;
    }, catalog);
    console.log('TOOLBAR 9 fonts, 9 sizes, 11 preset colors, 6 environments');
    assert.deepEqual(errors, []);
  });

  await check('picker searches by command, Chinese label and symbol and wraps the actual selection', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.fill('u+v');
    await source.evaluate((input) => input.setSelectionRange(0, input.value.length));
    await panel.locator('#open-formula-picker').click();
    const search = panel.locator('#template-search');
    await search.fill('zzzx-does-not-match');
    await panel.locator('#template-empty').waitFor();
    await search.fill('α');
    await panel.locator('#template-results [role=option]').first().waitFor();
    assert.match(await panel.locator('#template-results [role=option]').first().textContent(), /α|alpha/);
    await search.fill('根号');
    await panel.locator('#template-results [role=option]').first().waitFor();
    assert.match(await panel.locator('#template-results [role=option]').first().textContent(), /根号/);
    await search.fill('\\sqrt');
    await panel.locator('#template-results [role=option]').first().click();
    assert.equal(await source.inputValue(), '\\sqrt{u+v}');
  });

  await check('independent source and preview zoom, plus all quick buttons', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    const preview = panel.locator('#preview');
    const getSize = (field) => field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const normal = { source: await getSize(source), preview: await getSize(preview) };
    const zooms = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    for (const [area, field, other] of [
      ['source', source, preview],
      ['preview', preview, source],
    ]) {
      const otherSize = await getSize(other);
      for (const zoom of zooms) {
        await panel.locator('#' + area + '-zoom').selectOption(String(zoom));
        assert.ok(Math.abs((await getSize(field)) - normal[area] * zoom) < 0.1);
        assert.equal(await getSize(other), otherSize);
      }
    }
    const templates = ['x^{a}', 'x_{a}', '\\frac{a}{b}', '\\sqrt{a}'];
    const buttons = panel.locator('#quick-templates button');
    assert.equal(await buttons.count(), templates.length);
    for (const [index, expected] of templates.entries()) {
      await source.fill('');
      await buttons.nth(index).click();
      assert.equal(await source.inputValue(), expected);
      await preview.locator('.katex').waitFor();
    }
  });

  await check('IME, slash trigger, numerator and denominator, and undo/redo', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    const popup = panel.locator('#formula-completion');
    for (const [query, expected] of [
      ['x^/alpha', 'x^\\alpha'],
      ['x_/alpha', 'x_\\alpha'],
    ]) {
      await source.fill('');
      await source.pressSequentially(query);
      await popup.waitFor();
      await source.press('Tab');
      assert.equal(await source.inputValue(), expected);
    }
    await source.fill('');
    await source.pressSequentially('/frac');
    await source.press('Tab');
    await history(source, 'Control+z');
    assert.equal(await source.inputValue(), '/frac');
    await history(source, 'Control+y');
    assert.equal(await source.inputValue(), '\\frac{a}{b}');
    await source.fill('');
    await source.pressSequentially('/frac');
    await source.press('Tab');
    await source.pressSequentially('m+1');
    await source.press('Tab');
    assert.equal(await source.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)), 'b');
    await source.pressSequentially('n');
    assert.equal(await source.inputValue(), '\\frac{m+1}{n}');

    await source.fill('');
    await source.pressSequentially('/');
    const cdp = await context.newCDPSession(page);
    try {
      await cdp.send('Input.imeSetComposition', { text: 'fen', selectionStart: 3, selectionEnd: 3 });
      await popup.waitFor({ state: 'hidden' });
      await cdp.send('Input.insertText', { text: '分式' });
      await popup.waitFor();
      await source.press('Tab');
      assert.equal(await source.inputValue(), '\\frac{a}{b}');
    } finally {
      await cdp.detach();
    }
  });

  await check('zero-result Escape protects the draft, next Escape cancels normally', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.pressSequentially('x + /zzzz');
    await panel.locator('#completion-empty').filter({ hasText: '无匹配候选' }).waitFor();
    assert.equal(await panel.locator('#formula-completion').isVisible(), false);
    await source.press('Escape');
    assert.ok(await panel.locator('#completion-empty').isHidden());
    await panelTab.waitFor();
    assert.equal(await source.inputValue(), 'x + /zzzz');
    await source.press('Escape');
    await panelTab.waitFor({ state: 'detached' });
  });

  await check('font selection via arrow keys applies on Enter, then supports undo', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.pressSequentially('x+y');
    await source.evaluate((input) => input.setSelectionRange(0, 1));
    const font = panel.locator('#math-font');
    await font.press('ArrowDown');
    await font.press('ArrowDown');
    assert.equal(await source.inputValue(), 'x+y');
    await font.press('Enter');
    assert.equal(await source.inputValue(), '\\mathbf{x}+y');
    await history(source, 'Control+z');
    assert.equal(await source.inputValue(), 'x+y');
    await history(source, 'Control+y');
    assert.equal(await source.inputValue(), '\\mathbf{x}+y');
  });

  for (const [id, value, label] of [
    ['math-size', 'Large', 'size'],
    ['math-color', '#3366CC', 'color'],
  ]) {
    await check(`Undo restores the original source after applying toolbar ${label}`, async () => {
      const name = 'cancel.md';
      await openNote(name);
      const panel = await panelFor(name);
      const source = panel.locator('#source');
      await source.pressSequentially('x+y');
      await source.evaluate((input) => input.setSelectionRange(0, 1));
      await panel.locator('#' + id).selectOption(value);
      const styled = await source.inputValue();
      assert.notEqual(styled, 'x+y');
      await history(source, 'Control+z');
      assert.equal(await source.inputValue(), 'x+y');
      await history(source, 'Control+y');
      assert.equal(await source.inputValue(), styled);
    });
  }

  await check('Undo of a block completion restores the prior inline mode', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.pressSequentially('/cases');
    await source.press('Tab');
    assert.match(await source.inputValue(), /\\begin\{cases\}/);
    assert.equal(await panel.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
    await history(source, 'Control+z');
    assert.equal(await source.inputValue(), '/cases');
    assert.equal(await panel.locator('[data-mode=inline]').getAttribute('aria-pressed'), 'true');
    await history(source, 'Control+y');
    assert.equal(await panel.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
  });

  for (const name of ['multiline-code.md', 'html-pre.md', 'html-comment.md']) {
    await check(`formula command protects non-prose in ${name}`, async () => {
      await openNote(name);
      await key.press('ArrowDown');
      await key.press('Home');
      for (let i = 0; i < 3; i++) await key.press('Shift+ArrowRight');
      await chord();
      const feedback = page.locator('.notifications-toasts').getByText('请将公式放在 Markdown 正文中。');
      await Promise.race([feedback.waitFor(), panelTab.waitFor()]);
      assert.equal(await panelTab.count(), 0, 'Formula panel opened on a selection outside rendered prose');
    });
  }

  await check('switching to a selected formula loads its source or offers a draft decision', async () => {
    await openNote('switch-b.md');
    await openNote('switch-a.md');
    let panel = await panelFor('switch-a.md');
    await panel.locator('#source').fill('a+1');
    await openNote('switch-b.md');
    for (let i = 0; i < 3; i++) await key.press('Shift+ArrowRight');
    panel = await panelFor('switch-b.md', async () => {
      await chord();
      await page.getByText('载入所选公式', { exact: true }).first().click();
    });
    assert.equal(await panel.locator('#submit').textContent(), '替换');
    assert.equal(
      await panel.locator('#source').inputValue(),
      'b',
      'Switched target kept the previous draft without asking',
    );
  });

  await check('configured macros render, unknown commands and legacy eqnarray keep the draft', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.fill('\\LLdemo');
    await panel.locator('#preview .katex').waitFor();
    assert.equal(await panel.locator('#submit').isEnabled(), true);
    const obsolete = '\\begin{eqnarray}a &=& b\\end{eqnarray}';
    await source.fill(obsolete);
    await panel.locator('#feedback').filter({ hasText: '不支持 eqnarray' }).waitFor();
    assert.equal(await panel.locator('#submit').isDisabled(), true);
    assert.equal(await source.inputValue(), obsolete);
    await source.fill('\\unknownQAX');
    assert.equal(await panel.locator('#submit').isDisabled(), true);
  });

  await check('theme and Markdown math preference are reflected in the real VS Code panel', async () => {
    const name = 'theme.md';
    await openNote(name);
    const panel = await panelFor(name);
    const expectedTheme = theme.includes('High Contrast')
      ? theme.includes('Light')
        ? 'vscode-high-contrast-light'
        : 'vscode-high-contrast'
      : theme.includes('Light')
        ? 'vscode-light'
        : 'vscode-dark';
    assert.ok(await panel.evaluate((value) => document.body.classList.contains(value), expectedTheme));
    const source = panel.locator('#source');
    await source.fill('\\frac{1}{2}');
    await panel.locator('#preview .katex').waitFor();
    assert.equal(await panel.locator('#notice').isVisible(), !mathEnabled);
    assert.equal(await panel.locator('#submit').isEnabled(), true);
    await source.press('Control+Enter');
    await closeAndSave(name, '$\\frac{1}{2}$' + fixtures[name]);
  });

  await check('invalid insertion point and inline spacing safely retain the draft', async () => {
    const name = 'reject-block.md';
    await openNote(name);
    await key.press('ArrowRight');
    let panel = await panelFor(name);
    await panel.locator('[data-mode=block]').click();
    await panel.locator('#source').fill('x');
    await panel.locator('#submit').click();
    panel = await frameWith('#source');
    await panel.locator('#feedback').filter({ hasText: '空行' }).waitFor();
    assert.equal(await panel.locator('#source').inputValue(), 'x');
    await panel.locator('[data-mode=inline]').click();
    await panel.locator('#source').fill(' x ');
    if (await panel.locator('#submit').isEnabled()) await panel.locator('#submit').click();
    panel = await frameWith('#source');
    await panel.locator('#feedback').filter({ hasText: '空格或制表符' }).waitFor();
    assert.equal(await panel.locator('#source').inputValue(), ' x ');
    assert.equal(await text(name), fixtures[name]);
  });

  await check('shortcut, offline preview, insert, caret, and undo', async () => {
    const name = 'insert.md';
    await openNote(name);
    const panel = await panelFor(name);
    if (offline) assert.equal(await panel.evaluate(() => navigator.onLine), false);
    const source = panel.locator('#source');
    assert.ok(await panel.locator('#submit').isDisabled());
    await source.fill(String.raw`\notacommand`);
    assert.ok(await panel.locator('#submit').isDisabled());
    await panel
      .locator('#feedback')
      .filter({ hasText: /ParseError|Undefined control/ })
      .waitFor();
    await source.fill('x^2');
    await panel.locator('#preview .katex').waitFor();
    const font = await panel.evaluate(() =>
      document.fonts.load('16px KaTeX_Main', 'x').then((fonts) => fonts.length),
    );
    assert.ok(font > 0, 'locally bundled KaTeX font');
    await source.press('Control+Enter');
    await closeAndSave(name, '$x^2$' + fixtures[name]);
    await key.insertText('续');
    await closeAndSave(name, '$x^2$续' + fixtures[name]);
    await key.press('Control+z');
    await key.press('Control+z');
    await closeAndSave(name, fixtures[name]);
  });

  await check('command palette replaces only the selected repeated formula', async () => {
    const name = 'replace.md';
    await openNote(name);
    await key.press('End');
    await key.press('ArrowLeft');
    for (let i = 0; i < 3; i++) await key.press('Shift+ArrowLeft');
    const panel = await panelFor(name, () => command('LaTeXLive: 打开或编辑公式'));
    assert.equal(await panel.locator('#source').inputValue(), 'x');
    await panel.locator('#source').fill('y^2');
    await panel.locator('#submit').click();
    await closeAndSave(name, '🙂 $x$ 和 $y^2$。\n');
    await key.press('Control+z');
    await closeAndSave(name, fixtures[name]);
  });

  await check('block insertion preserves CRLF and renders in built-in Markdown preview', async () => {
    const name = 'block.md';
    await openNote(name);
    await key.press('ArrowDown');
    const panel = await panelFor(name);
    await panel.locator('[data-mode=block]').click();
    await panel.locator('#source').fill(String.raw`\frac{1}{2}`);
    await panel.locator('#preview .katex-display').waitFor();
    await panel.locator('#submit').click();
    await closeAndSave(name, '起始段落。\r\n\r\n$$\r\n\\frac{1}{2}\r\n$$\r\n\r\n下一段。\r\n');
    await command('Markdown: Open Preview to the Side');
    const preview = await frameWith('.katex-display');
    assert.ok(await preview.locator('.katex').count());
    await key.press('Control+w');
  });

  await check('Escape and Cancel preserve the note and let the chord immediately reopen', async () => {
    const name = 'cancel.md';
    await openNote(name);
    let panel = await panelFor(name);
    await panel.locator('#source').fill('x');
    await panel.locator('#source').press('Escape');
    await panelTab.waitFor({ state: 'detached' });
    panel = await panelFor(name);
    assert.equal(await panel.locator('#source').inputValue(), '');
    await panel.locator('#source').fill('y');
    await panel.locator('#cancel').click();
    await closeAndSave(name, fixtures[name]);
    await panelFor(name);
  });

  await check('tools validate matrix columns and scoped RGB, and keep rendering locally', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    const equation = String.raw`a & b \\ c & d`;
    await panel.locator('[data-mode=block]').click();
    await source.fill(equation);
    await panel.locator('#environment').selectOption('array');
    await panel.locator('#columns').fill('l');
    await panel.locator('#apply-environment').click();
    await panel.locator('#feedback').filter({ hasText: '列数' }).waitFor();
    assert.equal(await source.inputValue(), equation);
    await panel.locator('#columns').fill('lr');
    await panel.locator('#apply-environment').click();
    await panel.locator('#preview .katex-display .mtable').first().waitFor();
    assert.equal(await source.inputValue(), String.raw`\begin{array}{lr}${equation}\end{array}`);
    await source.fill('x+y');
    await source.evaluate((input) => input.setSelectionRange(0, 1));
    await panel.locator('#math-color').selectOption('custom');
    await panel.locator('#color-value').fill('256,0,0');
    await panel.locator('#apply-color').click();
    await panel.locator('#feedback').filter({ hasText: '0 到 255' }).waitFor();
    assert.equal(await source.inputValue(), 'x+y');
    await panel.locator('#color-value').fill('51,102,204');
    await panel.locator('#apply-color').click();
    assert.equal(await source.inputValue(), String.raw`\textcolor{#3366CC}{x}+y`);
    await panel.locator('#preview [style*="color:"]').first().waitFor();
  });

  await check('pasting a fully delimited formula imports only its contents', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.fill('old');
    await source.evaluate((input) => {
      input.select();
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', String.raw`\[ \frac{1}{2} \]`);
      input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    });
    assert.equal(await source.inputValue(), String.raw`\frac{1}{2}`);
    assert.equal(await panel.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
    await panel.locator('#preview .katex-display').waitFor();
  });

  await check('undo inside the formula source restores the query after accepting a completion', async () => {
    const name = 'cancel.md';
    await openNote(name);
    const panel = await panelFor(name);
    const source = panel.locator('#source');
    await source.pressSequentially('/frac');
    await source.press('Tab');
    assert.equal(await source.inputValue(), String.raw`\frac{a}{b}`);
    await history(source, 'Control+z');
    assert.equal(await source.inputValue(), '/frac');
  });

  await check('fenced and indented code both reject the formula command', async () => {
    const name = 'guard.md';
    await openNote(name);
    await key.press('ArrowDown');
    await chord();
    const notification = page.locator('.notifications-toasts').getByText('请将公式放在 Markdown 正文中。');
    await notification.waitFor();
    assert.equal(await panelTab.count(), 0);
    await key.press('Control+End');
    await key.press('ArrowUp');
    await key.press('End');
    await chord();
    await notification.first().waitFor();
    assert.equal(await panelTab.count(), 0);
  });

  await check('switching notes still submits to the original target', async () => {
    const name = 'cross.md';
    await openNote('other.md');
    await openNote(name);
    let panel = await panelFor(name);
    await panel.locator('#source').fill('n');
    await noteTab('other.md').click();
    await panelTab.click();
    panel = await frameWith('#source');
    assert.equal(await panel.locator('#source').inputValue(), 'n');
    await panel.locator('#submit').click();
    await closeAndSave(name, '$n$' + fixtures[name]);
    assert.equal(await text('other.md'), fixtures['other.md']);
  });

  for (const scenario of ['stale', 'closed', 'readonly', 'readonlyFile']) {
    await check(scenario + ' target refuses to write and keeps the draft', async () => {
      const name = scenario + '.md';
      await openNote(name);
      let panel = await panelFor(name);
      await panel.locator('#source').fill('z');
      await noteTab(name).click();
      if (scenario === 'stale') {
        await key.press('Control+Home');
        await key.insertText('改');
        await key.press('Control+s');
      } else if (scenario === 'closed') {
        await key.press('Control+w');
      } else if (scenario === 'readonly') {
        await openNote(name);
        await key.press('F9');
        const editor = page.locator('.editor-group-container.active .monaco-editor .view-lines').first();
        const before = await editor.innerText();
        await key.press('Control+Home');
        await key.insertText('测试写入');
        await sleep(200);
        assert.equal(await editor.innerText(), before, 'fixture must reject typing in the read-only editor');
      } else {
        const path = join(notes, name);
        await chmod(path, 0o444);
        assert.equal((await stat(path)).mode & 0o222, 0, 'fixture must have the read-only file attribute');
      }
      await panelTab.click();
      panel = await frameWith('#source');
      assert.equal(await panel.locator('#source').inputValue(), 'z');
      await panel.locator('#source').press('Control+Enter');
      await sleep(300);
      if (!(await panelTab.count())) {
        await key.press('Control+s');
        await sleep(300);
        const visible = await page
          .locator('.editor-group-container.active .monaco-editor .view-lines')
          .first()
          .innerText();
        assert.fail(
          'Panel closed on a protected target. Visible document: ' +
            JSON.stringify(visible) +
            '. Saved file: ' +
            JSON.stringify(await text(name)),
        );
      }
      panel = await frameWith('#source');
      await panel
        .locator('#feedback')
        .filter({ hasText: scenario.startsWith('readonly') ? '只读' : '已关闭或修改' })
        .waitFor();
      assert.equal(await panel.locator('#source').inputValue(), 'z');
      assert.equal(await text(name), (scenario === 'stale' ? '改' : '') + fixtures[name]);
    });
  }

  await check('Chinese inline with preview', async () => {
    const name = 'chinese.md';
    await openNote(name);
    await key.press('ArrowRight');
    let p = await panelFor(name);
    await p.locator('#source').fill('a^2+b^2=c^2');
    await p.locator('#source').press('Control+Enter');
    await closeAndSave(name, '前$a^2+b^2=c^2$后。\n');
    await command('Markdown: Open Preview to the Side');
    const preview = await frameWith('p .katex');
    const contents = await preview.locator('p .katex annotation').first().textContent();
    console.log('inline rendered', contents);
    assert.equal(contents, 'a^2+b^2=c^2');
    await key.press('Control+w');
  });
  await check('stale retarget recovery', async () => {
    const name = 'recover.md';
    await openNote(name);
    let p = await panelFor(name);
    await p.locator('#source').fill('k');
    await openNote(name);
    await key.insertText('改');
    await key.press('Control+s');
    await panelTab.click();
    p = await frameWith('#source');
    await p.locator('#source').press('Control+Enter');
    await p.locator('#feedback').filter({ hasText: '已关闭或修改' }).waitFor();
    await openNote(name);
    p = await panelFor(name);
    await p.locator('#feedback').filter({ hasText: '已关闭或修改' }).waitFor({ state: 'hidden' });
    assert.equal(await p.locator('#source').inputValue(), 'k');
    await p.locator('#source').press('Control+Enter');
    await closeAndSave(name, '$k$改' + fixtures[name]);
  });

  await check('empty explanation and invalid input', async () => {
    await openNote('cancel.md');
    const p = await panelFor('cancel.md'),
      src = p.locator('#source');
    await src.fill('\\frac{');
    assert.equal(await p.locator('#submit').isDisabled(), true);
    assert.match(await p.locator('#feedback').textContent(), /KaTeX|error/i);
    await src.fill('');
    console.log(
      'blank state',
      JSON.stringify(await p.locator('#feedback').textContent()),
      await p.locator('#submit').isDisabled(),
    );
    assert.ok((await p.locator('#feedback').textContent()).trim());
  });
  for (const kind of ['quick', 'picker', 'environment'])
    await check('source undo ' + kind, async () => {
      await openNote('cancel.md');
      const p = await panelFor('cancel.md'),
        src = p.locator('#source');
      await src.pressSequentially('x+y');
      await src.evaluate((e) => e.setSelectionRange(0, 1));
      if (kind === 'quick') await p.locator('#quick-templates button').nth(2).click();
      if (kind === 'picker') {
        await p.locator('#open-formula-picker').click();
        await p.locator('#template-search').fill('frac');
        await p.locator('#template-search').press('Enter');
      }
      if (kind === 'environment') {
        await p.locator('#environment').selectOption('aligned');
        await p.locator('#apply-environment').click();
      }
      const before = await src.inputValue();
      assert.notEqual(before, 'x+y');
      await history(src, 'Control+z');
      console.log('undo', kind, JSON.stringify([before, await src.inputValue()]));
      assert.equal(await src.inputValue(), 'x+y');
      assert.equal(await src.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)), 'x');
      await history(src, 'Control+y');
      assert.equal(await src.inputValue(), before);
    });
  await check('single gesture and hidden draft', async () => {
    await openNote('both.md');
    let p = await panelFor('both.md');
    await p.locator('#source').fill('a+1');
    await p.locator('[data-mode=block]').click();
    await panelTab.click();
    await openNote('other.md');
    await panelTab.click();
    p = await frameWith('#source');
    await p.locator('#target').filter({ hasText: 'both.md' }).waitFor();
    assert.equal(await p.locator('#source').inputValue(), 'a+1');
    assert.equal(await p.locator('[data-mode=block]').getAttribute('aria-pressed'), 'true');
    await p.locator('[data-mode=inline]').click();
    await p.locator('#source').evaluate((e) => {
      for (let i = 0; i < 2; i++)
        e.dispatchEvent(
          new KeyboardEvent('keydown', { ctrlKey: true, key: 'Enter', bubbles: true, cancelable: true }),
        );
    });
    await closeAndSave('both.md', '$a+1$原文。\n');
  });
  await check('cancel and keep at retarget', async () => {
    await openNote('switch-b.md');
    await openNote('switch-a.md');
    let p = await panelFor('switch-a.md');
    await p.locator('#source').fill('t+2');
    for (const keep of [false, true]) {
      await openNote('switch-b.md');
      for (let i = 0; i < 3; i++) await key.press('Shift+ArrowRight');
      await chord();
      const keepButton = page.getByText('保留草稿并切换', { exact: true }).first();
      await keepButton.waitFor();
      if (keep) await keepButton.click();
      else await key.press('Escape');
      p = await frameWith('#source');
      await p
        .locator('#target')
        .filter({ hasText: keep ? 'switch-b.md' : 'switch-a.md' })
        .waitFor();
      assert.equal(await p.locator('#source').inputValue(), 't+2');
    }
    await p.locator('#submit').click();
    await closeAndSave('switch-b.md', '$t+2$ 是乙笔记的公式。\n');
    assert.equal(await text('switch-a.md'), fixtures['switch-a.md']);
  });

  for (const name of ['nested.md', 'table.md']) {
    await check('protects the original Markdown in ' + name, async () => {
      await openNote(name);
      if (name === 'table.md') {
        await command('Markdown: Open Preview to the Side');
        const preview = await frameWith('td code');
        assert.equal(await preview.locator('td code').first().textContent(), '$x$');
        await noteTab(name).click();
        await openNote(name);
        await key.press('Control+End');
        for (let i = 0; i < 3; i++) await key.press('ArrowLeft');
        for (let i = 0; i < 3; i++) await key.press('Shift+ArrowLeft');
      } else {
        for (let i = 0; i < 3; i++) await key.press('ArrowRight');
      }
      await chord();
      const reason = name === 'table.md' ? 'Markdown 正文' : '已有公式内';
      await page.locator('.notifications-toasts').getByText(reason).first().waitFor();
      assert.equal(await panelTab.count(), 0);
      assert.equal(await text(name), fixtures[name]);
    });
  }
  await check('plain text has no enabled formula shortcut', async () => {
    await openNote('text.txt');
    await chord();
    assert.equal(await panelTab.count(), 0);
  });
  assert.ok(passed + failures > 0, 'No host scenarios matched the filter');
  console.log(`VS Code: ${passed} passed, ${failures} failed`);
  await writeFile(
    join(root, 'desktop-scenarios.json'),
    JSON.stringify({ passed, failures, scenarios: scenarioResults }, null, 2),
  );
  if (failures) process.exitCode = 1;
} finally {
  if (app.exitCode === null) app.kill();
  if (browser) await browser.close().catch(() => {});
  clearTimeout(watchdog);
  console.log(root);
}
