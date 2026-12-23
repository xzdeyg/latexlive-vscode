import { isEscaped, type Span } from '../src/markdown.ts';
import { findShortcuts } from './formulaCatalog.ts';
import type { Shortcut } from './formulaTools.ts';

interface SlashCompletion {
  range: Span;
  query: string;
}

export function readSlashCompletion(source: string, caret: number): SlashCompletion | undefined {
  const start = source.lastIndexOf('/', caret - 1);
  if (start < 0 || start >= caret) return;
  const previous = source[start - 1];
  if (previous && !/[\s({\[,+=&^_-]/u.test(previous)) return;
  if ((previous === '^' || previous === '_') && isEscaped(source, start - 1)) return;

  const query = source.slice(start + 1, caret);
  if (!/\s/u.test(query)) return { range: { start, end: caret }, query };
}

export function setupFormulaCompletion(
  input: HTMLTextAreaElement,
  canEdit: () => boolean,
  insert: (shortcut: Shortcut, range: Span) => void,
): () => void {
  const popup = document.querySelector<HTMLElement>('#formula-completion')!;
  const list = document.querySelector<HTMLElement>('#source-completions')!;
  const empty = document.querySelector<HTMLElement>('#completion-empty')!;
  let completion: SlashCompletion | undefined;
  let active: HTMLElement | undefined;

  function highlight(option?: HTMLElement): void {
    active?.setAttribute('aria-selected', 'false');
    active = option;
    if (option) {
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function hide(): void {
    empty.hidden = true;
    popup.hidden = true;
    highlight();
  }

  function close(): void {
    completion = undefined;
    hide();
  }

  function caretIsAtCompletion(): boolean {
    return completion !== undefined && input.selectionStart === completion.range.end &&
      input.selectionEnd === completion.range.end;
  }

  function refresh(): void {
    const caret = input.selectionEnd;
    const match = input.selectionStart === caret ? readSlashCompletion(input.value, caret) : undefined;
    completion = match;
    if (!match) {
      hide();
      return;
    }

    const rows = findShortcuts(match.query, 0).slice(0, 8).map(({ shortcut, notation }, index) => {
      const row = document.createElement('div');
      row.id = 'source-completion-' + index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const label = document.createElement('span');
      label.textContent = shortcut.label;
      const code = document.createElement('code');
      code.textContent = notation;
      row.append(label, code);
      // Keep the source focused until click can replace the query at the caret.
      row.addEventListener('mousedown', event => event.preventDefault());
      row.addEventListener('click', () => {
        if (canEdit() && completion === match && caretIsAtCompletion()) {
          insert(shortcut, match.range);
        }
      });
      return row;
    });
    list.replaceChildren(...rows);
    list.scrollTop = 0;
    popup.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    highlight(rows[0]);
    active?.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('input', event => {
    if (!(event instanceof InputEvent) || event.isComposing || !canEdit()) return;
    if (completion || (event.inputType === 'insertText' && event.data === '/')) refresh();
  });
  input.addEventListener('compositionstart', hide);
  input.addEventListener('compositionend', event => {
    if (canEdit() && (completion || event.data === '/')) refresh();
  });
  input.addEventListener('selectionchange', () => {
    if (completion && canEdit() && !caretIsAtCompletion()) close();
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (!canEdit() || !caretIsAtCompletion() || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;

    if (event.key === 'Escape') {
      close();
    } else if (!active) {
      return;
    } else if (event.key === 'Tab') {
      active.click();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const next = event.key === 'ArrowDown' ? active.nextElementSibling : active.previousElementSibling;
      if (next instanceof HTMLElement) {
        highlight(next);
        next.scrollIntoView({ block: 'nearest' });
      }
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  return close;
}
