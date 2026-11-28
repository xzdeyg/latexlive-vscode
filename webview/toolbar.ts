import katex from 'katex';
import type { Span } from '../src/markdown.ts';
import { categories, colors, fonts, sizes } from './formulaCatalog';
import { changeEnvironment, fillShortcut, normalizeColor, type Draft, type Environment, type Shortcut, type SourceEdit } from './formulaTools';

interface FormulaTools {
  input: HTMLTextAreaElement;
  getDraft(): Draft;
  canEdit(): boolean;
  validate(draft: Draft): string | undefined;
  edit(range: Span, edit: SourceEdit, mode?: Draft['mode'], environments?: Draft['environments']): void;
  showError(error: string): void;
}

function selectOptions(select: HTMLSelectElement, options: readonly (readonly [string, string])[]): void {
  select.replaceChildren(...options.map(([label, value]) => new Option(label, value)));
}

export function setupFormulaTools(tools: FormulaTools): void {
  const { input } = tools;
  const range = () => ({ start: input.selectionStart, end: input.selectionEnd });
  const insert = (shortcut: Shortcut) => {
    if (!tools.canEdit()) return;
    const selection = range();
    const edit = fillShortcut(input.value, selection, shortcut);
    tools.edit(selection, edit, shortcut.block || /[\r\n]/.test(edit.text) ? 'block' : undefined);
  };

  const category = document.querySelector<HTMLSelectElement>('#category')!;
  const templates = document.querySelector<HTMLElement>('#templates')!;
  selectOptions(category, categories.map(({ label }, index) => [label, String(index)]));
  function showCategory(): void {
    const groups = categories[category.selectedIndex].groups.map(group => {
      const section = document.createElement('div');
      section.className = 'template-section';
      if (group.label) {
        const heading = document.createElement('h2');
        heading.textContent = group.label;
        section.append(heading);
      }
      const buttons = document.createElement('div');
      buttons.className = 'template-buttons';
      for (const shortcut of group.shortcuts) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'template-button';
        button.setAttribute('aria-label', shortcut.label);
        const example = fillShortcut('', { start: 0, end: 0 }, shortcut).text;
        button.title = shortcut.label + '\n' + example;
        const preview = document.createElement('span');
        preview.setAttribute('aria-hidden', 'true');
        katex.render(example, preview, {
          displayMode: true,
          output: 'html',
          throwOnError: false,
          trust: false,
        });
        button.append(preview);
        button.addEventListener('click', () => insert(shortcut));
        buttons.append(button);
      }
      section.append(buttons);
      return section;
    });
    templates.replaceChildren(...groups);
    templates.scrollTop = 0;
  }
  category.addEventListener('change', showCategory);
  showCategory();

  const environment = document.querySelector<HTMLSelectElement>('#environment')!;
  const applyEnvironment = document.querySelector<HTMLButtonElement>('#apply-environment')!;
  const columns = document.querySelector<HTMLInputElement>('#columns')!;
  selectOptions(environment, [
    ['环境', ''], ['无环境', 'none'], ['多行对齐 align', 'align'], ['嵌入式对齐 aligned', 'aligned'],
    ['多行居中 gathered', 'gathered'], ['分段函数 cases', 'cases'], ['长等式分行 split', 'split'],
    ['按列对齐 array', 'array'],
  ]);
  environment.addEventListener('change', () => {
    applyEnvironment.hidden = !environment.value;
    columns.parentElement!.hidden = environment.value !== 'array';
  });
  applyEnvironment.addEventListener('click', () => {
    if (!tools.canEdit()) return;
    const result = changeEnvironment(tools.getDraft(), range(), environment.value as Environment, columns.value.trim());
    if (typeof result === 'string') {
      tools.showError(result);
    } else {
      const error = tools.validate(result.draft);
      if (error) {
        tools.showError('环境切换失败。' + error);
      } else {
        tools.edit(result.range, result, result.draft.mode, result.draft.environments);
      }
    }
  });

  const font = document.querySelector<HTMLSelectElement>('#math-font')!;
  selectOptions(font, [['字体', ''], ...fonts.map(([label, command]) => [label, command] as const)]);
  font.addEventListener('change', () => {
    const selected = fonts.find(([, command]) => command === font.value);
    if (selected) {
      const [label, command, example] = selected;
      insert({ label, template: `\\${command}{□}`, example });
    }
    font.selectedIndex = 0;
  });

  const size = document.querySelector<HTMLSelectElement>('#math-size')!;
  selectOptions(size, [['字号', ''], ...sizes]);
  size.addEventListener('change', () => {
    if (size.value) {
      insert({ label: '字号', template: `{\\${size.value} □}` });
    }
    size.selectedIndex = 0;
  });

  const color = document.querySelector<HTMLSelectElement>('#math-color')!;
  const custom = document.querySelector<HTMLElement>('#custom-color')!;
  const colorValue = document.querySelector<HTMLInputElement>('#color-value')!;
  const applyColor = (value: string) => {
    if (!tools.canEdit()) return;
    const normalized = normalizeColor(value);
    if (!normalized) {
      tools.showError('请输入六位十六进制颜色或三个 0 到 255 的 RGB 值。');
      return;
    }
    insert({ label: '颜色', template: `\\textcolor{${normalized}}{□}` });
    custom.hidden = true;
    color.selectedIndex = 0;
  };
  selectOptions(color, [['颜色', ''], ...colors, ['自定义 RGB', 'custom']]);
  color.addEventListener('change', () => {
    custom.hidden = color.value !== 'custom';
    if (color.value === 'custom') {
      colorValue.focus();
    } else if (color.value) {
      applyColor(color.value);
    }
  });
  document.querySelector<HTMLButtonElement>('#apply-color')!.addEventListener('click', () => applyColor(colorValue.value));
  colorValue.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.ctrlKey && !event.isComposing) {
      event.preventDefault();
      applyColor(colorValue.value);
    }
  });

  for (const area of ['source', 'preview']) {
    const zoom = document.querySelector<HTMLSelectElement>('#' + area + '-zoom')!;
    const element = document.getElementById(area)!;
    selectOptions(zoom, [75, 90, 100, 110, 125, 150, 175, 200].map(percent =>
      [percent + '%', String(percent / 100)]));
    zoom.value = '1';
    zoom.addEventListener('change', () => element.style.setProperty('--' + area + '-zoom', zoom.value));
  }
}
