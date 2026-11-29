import katex from 'katex';
import { categories, findShortcuts, quickShortcuts } from './formulaCatalog';
import { fillShortcut, type Shortcut } from './formulaTools';

const searchLimit = 40;

function renderPreview(shortcut: Shortcut): { preview: HTMLSpanElement; example: string } {
  const example = fillShortcut('', { start: 0, end: 0 }, shortcut).text;
  const preview = document.createElement('span');
  preview.className = 'template-math';
  preview.setAttribute('aria-hidden', 'true');
  katex.render(example, preview, { displayMode: true, output: 'html', throwOnError: false, trust: false });
  return { preview, example };
}

export function setupFormulaPicker(canEdit: () => boolean, insert: (shortcut: Shortcut) => void): void {
  const opener = document.querySelector<HTMLButtonElement>('#open-formula-picker')!;
  const dialog = document.querySelector<HTMLDialogElement>('#formula-picker')!;
  const search = document.querySelector<HTMLInputElement>('#template-search')!;
  const list = document.querySelector<HTMLElement>('#template-results')!;
  const empty = document.querySelector<HTMLElement>('#template-empty')!;
  const count = document.querySelector<HTMLElement>('#template-count')!;
  let categoryIndex = 0;
  let active: HTMLElement | undefined;
  let composing = false;

  const categoryButtons = categories.map(({ label }, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      categoryIndex = index;
      search.value = '';
      showChoices();
      search.focus();
    });
    return button;
  });
  document.querySelector('#template-categories')!.append(...categoryButtons);

  const quickTemplates = document.querySelector('#quick-templates')!;
  for (const shortcut of quickShortcuts) {
    const button = document.createElement('button');
    button.type = 'button';
    const { preview, example } = renderPreview(shortcut);
    button.title = example;
    button.append(preview, shortcut.label);
    button.addEventListener('click', () => insert(shortcut));
    quickTemplates.append(button);
  }

  function highlight(option?: HTMLElement): void {
    active?.setAttribute('aria-selected', 'false');
    active = option;
    if (option) {
      option.setAttribute('aria-selected', 'true');
      search.setAttribute('aria-activedescendant', option.id);
    } else {
      search.removeAttribute('aria-activedescendant');
    }
  }

  function showChoices(): void {
    const searching = Boolean(search.value.trim());
    const entries = findShortcuts(search.value, categoryIndex);
    const choices = searching ? entries.slice(0, searchLimit) : entries;
    const rows = choices.map(({ shortcut, notation, category, group }, index) => {
      const row = document.createElement('div');
      row.id = 'template-option-' + index;
      row.className = 'template-option';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const { preview, example } = renderPreview(shortcut);
      row.title = shortcut.label + '\n' + example;

      const body = document.createElement('span');
      const label = document.createElement('span');
      label.className = 'template-label';
      label.textContent = shortcut.label;
      const details = document.createElement('span');
      details.className = 'template-details';
      const code = document.createElement('code');
      code.textContent = notation;
      const context = [searching ? category : group, shortcut.block ? '块级' : ''].filter(Boolean).join(' · ');
      details.append(code, context);
      body.append(label, details);
      row.append(preview, body);
      row.addEventListener('click', () => {
        if (canEdit()) {
          dialog.close();
          insert(shortcut);
        }
      });
      return row;
    });

    list.replaceChildren(...rows);
    list.parentElement!.scrollTop = 0;
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    search.setAttribute('aria-expanded', String(rows.length > 0));
    highlight(rows[0]);
    count.textContent = entries.length > rows.length ? `显示前 ${rows.length} 项，共 ${entries.length} 项` :
      rows.length > 0 ? `${rows.length} 项` : '';
    categoryButtons.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(!searching && index === categoryIndex));
    });
  }

  opener.addEventListener('click', () => {
    if (!canEdit() || dialog.open) return;
    search.value = '';
    showChoices();
    dialog.showModal();
  });
  document.querySelector('#close-formula-picker')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { composing = false; });
  search.addEventListener('input', showChoices);
  search.addEventListener('compositionstart', () => { composing = true; });
  search.addEventListener('compositionend', () => { composing = false; });
  dialog.addEventListener('cancel', event => {
    if (composing) event.preventDefault();
  });
  dialog.addEventListener('keydown', event => {
    // Keep the panel's submit and cancel shortcuts outside the picker.
    event.stopPropagation();
    if (event.isComposing || composing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.key === 'Enter' && event.ctrlKey) event.preventDefault();
    if (event.target !== search || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      active?.click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? active?.nextElementSibling : active?.previousElementSibling;
      if (next instanceof HTMLElement) {
        highlight(next);
        next.scrollIntoView({ block: 'nearest' });
      }
    }
  });
}
