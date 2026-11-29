import katex from 'katex';
import { needsDisplayMode, readPastedFormula } from '../src/formula';
import type { Span } from '../src/markdown';
import type { PanelMessage, WebviewMessage } from '../src/panel';
import { changedSpan, hasEqnarray, rebaseEnvironments, type Draft, type SourceEdit } from './formulaTools';
import { setupFormulaTools } from './toolbar';

declare function acquireVsCodeApi<T>(): {
  getState(): T | undefined;
  setState(state: T): void;
  postMessage(message: WebviewMessage): void;
};

const vscode = acquireVsCodeApi<Draft>();
const restoredDraft = vscode.getState();
const input = document.querySelector<HTMLTextAreaElement>('#source')!;
const preview = document.querySelector<HTMLElement>('#preview')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const submit = document.querySelector<HTMLButtonElement>('#submit')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
const toolControls = document.querySelector<HTMLFieldSetElement>('#formula-tools')!;

let target: PanelMessage['target'] | undefined;
let mode: Draft['mode'] = 'inline';
let environments: NonNullable<Draft['environments']> = [];
let previousSource = '';
let composing = false;

function updateControls(busy: boolean, canSubmit: boolean): void {
  submit.disabled = busy || !canSubmit;
  for (const button of modeButtons) {
    button.disabled = busy;
  }
  toolControls.disabled = busy || !target;
  cancel.disabled = busy;
  input.readOnly = busy;
}

function getDraft(): Draft {
  return { source: input.value, mode, environments };
}

function validate(draft: Draft, destination?: HTMLElement): string | undefined {
  const { source, mode } = draft;
  if (!target || !source.trim()) return;
  if (hasEqnarray(source)) {
    return '当前预览不支持 eqnarray。请手动改用 align 或 align*，并将 a &=& b 一类对齐写法改为 a &= b。';
  }
  if (mode === 'inline' && (/[\r\n]/.test(source) || needsDisplayMode(source))) {
    return '多行公式及 align 等环境请使用块级模式。';
  }
  try {
    const options = {
      displayMode: mode === 'block',
      // KaTeX writes \gdef macros into this object. Each preview gets a clean copy.
      macros: { ...target.macros },
      trust: false,
      throwOnError: true,
    };
    if (destination) {
      katex.render(source, destination, options);
    } else {
      katex.renderToString(source, options);
    }
  } catch (cause) {
    return cause instanceof Error ? cause.message : '无法预览这个公式。';
  }
}

function render(error?: string, busy = input.readOnly): void {
  const draft = getDraft();
  vscode.setState(draft);
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  preview.replaceChildren();
  const previewError = validate(draft, preview);
  feedback.textContent = error ?? previewError ?? '';
  updateControls(busy, Boolean(target && draft.source.trim() && !previewError));
}

function editSource(range: Span, edit: SourceEdit, nextMode = mode, nextEnvironments?: Draft['environments']): void {
  environments = nextEnvironments ?? rebaseEnvironments(environments, range, edit.text.length);
  input.setRangeText(edit.text, range.start, range.end, 'end');
  previousSource = input.value;
  mode = nextMode;
  input.focus();
  input.setSelectionRange(edit.selection.start, edit.selection.end);
  render();
}

setupFormulaTools({
  input, getDraft, validate, edit: editSource,
  canEdit: () => !input.readOnly && !composing && Boolean(target),
  showError: error => render(error),
});

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    mode = button.dataset.mode === 'block' ? 'block' : 'inline';
    render();
  });
}

function apply(): void {
  if (!submit.disabled && !composing) {
    feedback.textContent = '';
    updateControls(true, false);
    vscode.postMessage({ type: 'submit', formula: { source: input.value, mode } });
  }
}

input.addEventListener('input', () => {
  const edit = changedSpan(previousSource, input.value);
  environments = rebaseEnvironments(environments, edit, edit.replacementLength);
  previousSource = input.value;
  render();
});
input.addEventListener('compositionstart', () => { composing = true; });
input.addEventListener('compositionend', () => { composing = false; });
input.addEventListener('paste', event => {
  if (input.selectionStart !== 0 || input.selectionEnd !== input.value.length) {
    return;
  }
  const pasted = readPastedFormula(event.clipboardData?.getData('text/plain') ?? '');
  if (pasted) {
    event.preventDefault();
    const caret = pasted.source.length;
    editSource({ start: 0, end: input.value.length },
      { text: pasted.source, selection: { start: caret, end: caret } }, pasted.mode, []);
  }
});
submit.addEventListener('click', apply);
cancel.addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));
document.addEventListener('keydown', event => {
  // Track native composition, the textarea lifecycle, and Windows IME key code 229.
  if (event.isComposing || composing || event.keyCode === 229 || input.readOnly) {
    return;
  }
  if (event.key === 'Enter' && event.ctrlKey) {
    event.preventDefault();
    apply();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    vscode.postMessage({ type: 'cancel' });
  }
});

window.addEventListener('message', (event: MessageEvent<PanelMessage>) => {
  const message = event.data;
  if (message.type !== 'state') {
    return;
  }
  if (!target) {
    if (!restoredDraft && message.initial === undefined) {
      return;
    }
    const saved = restoredDraft ?? message.initial;
    input.value = saved?.source ?? '';
    previousSource = input.value;
    mode = saved?.mode ?? 'inline';
    environments = restoredDraft?.environments ?? [];
  }
  target = message.target;
  document.querySelector('#target')!.textContent = target.file + ' · 第 ' + target.line + ' 行';
  document.querySelector<HTMLElement>('#notice')!.hidden = target.mathEnabled;
  submit.textContent = target.replace ? '替换' : '插入';
  render(message.error, message.busy);
  input.focus();
});

vscode.postMessage({ type: 'ready', needsInitial: !restoredDraft });
