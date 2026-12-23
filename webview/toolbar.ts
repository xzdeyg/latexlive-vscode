import type { Span } from '../src/markdown.ts';
import { colors, fonts, sizes } from './formulaCatalog';
import { setupFormulaPicker } from './formulaPicker';
import { changeEnvironment, normalizeColor, type Draft, type Environment, type Shortcut, type SourceEdit } from './formulaTools';

interface FormulaTools {
  input: HTMLTextAreaElement;
  getDraft(): Draft;
  canEdit(): boolean;
  validate(draft: Draft): string | undefined;
  insert(shortcut: Shortcut): void;
  edit(range: Span, edit: SourceEdit, mode?: Draft['mode'], environments?: Draft['environments']): void;
  showError(error: string): void;
}

function selectOptions(select: HTMLSelectElement, options: readonly (readonly [string, string])[]): void {
  select.replaceChildren(...options.map(([label, value]) => new Option(label, value)));
}

export function setupFormulaTools(tools: FormulaTools): void {
  const { input, insert } = tools;
  const range = () => ({ start: input.selectionStart, end: input.selectionEnd });

  setupFormulaPicker(tools.canEdit, insert);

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
  columns.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && tools.canEdit()) {
      event.preventDefault();
      applyEnvironment.click();
    }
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
  const resetFont = () => { font.selectedIndex = 0; };
  const applyFont = () => {
    const selected = fonts[font.selectedIndex - 1];
    resetFont();
    if (selected) {
      const [label, command, example] = selected;
      insert({ label, template: `\\${command}{□}`, example });
    }
  };
  font.addEventListener('change', applyFont);
  font.addEventListener('blur', resetFont);
  font.addEventListener('pointerdown', resetFont);
  font.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing ||
        event.keyCode === 229) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      font.selectedIndex = Math.max(0, Math.min(fonts.length, font.selectedIndex + step));
    } else if (event.key === 'Enter' && font.selectedIndex > 0) {
      event.preventDefault();
      applyFont();
    } else if (event.key === 'Escape' && font.selectedIndex > 0) {
      event.preventDefault();
      event.stopPropagation();
      resetFont();
    }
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
    if (event.isComposing || event.keyCode === 229 || !tools.canEdit()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      custom.hidden = true;
      color.selectedIndex = 0;
      input.focus();
    } else if (event.key === 'Enter') {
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
