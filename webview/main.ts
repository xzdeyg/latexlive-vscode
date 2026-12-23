import katex from 'katex';
import { needsDisplayMode, readPastedFormula } from '../src/formula';
import type { Span } from '../src/markdown';
import type { PanelMessage, WebviewMessage } from '../src/panel';
import { setupFormulaCompletion } from './formulaCompletion';
import {
  changedSpan, fillShortcut, hasEqnarray, rebaseEnvironments, rebaseShortcutTabStop,
  type Draft, type Shortcut, type ShortcutTabStop, type SourceEdit,
} from './formulaTools';
import { setupFormulaTools } from './toolbar';

declare function acquireVsCodeApi<T>(): {
  getState(): T | undefined;
  setState(state: T): void;
  postMessage(message: WebviewMessage): void;
};

const vscode = acquireVsCodeApi<Draft & { draftRevision: number }>();
const restoredDraft = vscode.getState();
const input = document.querySelector<HTMLTextAreaElement>('#source')!;
const preview = document.querySelector<HTMLElement>('#preview')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const submit = document.querySelector<HTMLButtonElement>('#submit')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
const toolControls = document.querySelector<HTMLFieldSetElement>('#formula-tools')!;

let target: PanelMessage['target'] | undefined;
let targetRevision = 0;
let draftRevision = 0;
let mode: Draft['mode'] = 'inline';
let environments: NonNullable<Draft['environments']> = [];
let previousSource = '';
let composing = false;
let applyingSourceEdit = false;
let shortcutTabStop: ShortcutTabStop | undefined;
interface Snapshot extends Draft {
  selection: Span;
  tabStop?: ShortcutTabStop;
}

// Chromium owns text history, including normal typing and IME edits. Only
// tool replacements need extra state that a textarea cannot represent.
interface ToolEdit { before: Snapshot; after: Snapshot }
const undo: ToolEdit[] = [];
const redo: ToolEdit[] = [];

function snapshot(): Snapshot {
  return { ...getDraft(), selection: { start: input.selectionStart, end: input.selectionEnd }, tabStop: shortcutTabStop };
}

function restoreToolEdit(inputType: string): boolean {
  const back = inputType === 'historyUndo';
  if (!back && inputType !== 'historyRedo') {
    redo.length = 0;
    return false;
  }
  const stack = back ? undo : redo;
  const entry = stack.at(-1);
  if (!entry) return false;
  const from = back ? entry.after : entry.before;
  const to = back ? entry.before : entry.after;
  if (from.source !== previousSource || to.source !== input.value) return false;
  stack.pop();
  (back ? redo : undo).push(entry);
  mode = to.mode;
  environments = to.environments ?? [];
  shortcutTabStop = to.tabStop;
  input.setSelectionRange(to.selection.start, to.selection.end);
  previousSource = input.value;
  return true;
}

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
  if (!target) return;
  if (!source.trim()) return '请输入 LaTeX 公式。';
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
  vscode.setState({ ...draft, draftRevision });
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  preview.replaceChildren();
  const previewError = validate(draft, preview);
  feedback.textContent = error ?? previewError ?? '';
  updateControls(busy, Boolean(target && !previewError));
}

function rememberSource(): void {
  if (shortcutTabStop) shortcutTabStop = rebaseShortcutTabStop(shortcutTabStop, previousSource, input.value);
  previousSource = input.value;
}

function editSource(
  range: Span, edit: SourceEdit & { tabStop?: ShortcutTabStop }, nextMode = mode, nextEnvironments?: Draft['environments'],
): void {
  if (!canEdit()) return;
  closeCompletion();
  input.focus();
  const before = snapshot();
  input.setSelectionRange(range.start, range.end);
  applyingSourceEdit = true;
  try {
    if (!document.execCommand('insertText', false, edit.text)) {
      input.setSelectionRange(before.selection.start, before.selection.end);
      render('无法修改源码。请在源码框中重新选择插入位置。');
      return;
    }
  } finally {
    applyingSourceEdit = false;
  }
  environments = nextEnvironments ?? rebaseEnvironments(environments, range, edit.text.length);
  rememberSource();
  mode = nextMode;
  if (edit.tabStop) shortcutTabStop = edit.tabStop;
  input.setSelectionRange(edit.selection.start, edit.selection.end);
  if (before.source !== input.value) {
    undo.push({ before, after: snapshot() });
    if (undo.length > 100) undo.shift();
    redo.length = 0;
  }
  render();
}

function canEdit(): boolean {
  return !input.readOnly && !composing && !applyingSourceEdit && Boolean(target);
}

function insertShortcut(shortcut: Shortcut, completionRange?: Span): void {
  if (!canEdit()) return;
  const range = completionRange ?? { start: input.selectionStart, end: input.selectionEnd };
  const edit = fillShortcut(input.value, range, shortcut, completionRange ? '' : undefined);
  const nextMode = shortcut.block || /[\r\n]/.test(edit.text) ? 'block' : undefined;
  editSource(range, edit, nextMode);
}

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    mode = button.dataset.mode === 'block' ? 'block' : 'inline';
    render();
  });
}

function apply(): void {
  if (!submit.disabled && !composing) {
    closeCompletion();
    feedback.textContent = '';
    updateControls(true, false);
    vscode.postMessage({ type: 'submit', targetRevision, formula: { source: input.value, mode } });
  }
}

input.addEventListener('input', event => {
  if (applyingSourceEdit) return;
  if (!restoreToolEdit((event as InputEvent).inputType)) {
    const edit = changedSpan(previousSource, input.value);
    environments = rebaseEnvironments(environments, edit, edit.replacementLength);
    rememberSource();
  }
  render();
});
document.addEventListener('compositionstart', () => { composing = true; });
document.addEventListener('compositionend', () => { composing = false; }, true);
const closeCompletion = setupFormulaCompletion(input, canEdit, insertShortcut);
input.addEventListener('selectionchange', () => {
  if (shortcutTabStop && canEdit() && !selectionIsIn(shortcutTabStop.current)) shortcutTabStop = undefined;
});
input.addEventListener('blur', () => { shortcutTabStop = undefined; });
input.addEventListener('keydown', event => {
  if (event.key !== 'Tab' || event.defaultPrevented || event.shiftKey || event.ctrlKey || event.altKey ||
      event.metaKey || event.isComposing || event.keyCode === 229 || !canEdit() ||
      !shortcutTabStop || !selectionIsIn(shortcutTabStop.current)) return;

  event.preventDefault();
  closeCompletion();
  const { next } = shortcutTabStop;
  shortcutTabStop = undefined;
  input.setSelectionRange(next.start, next.end);
});

function selectionIsIn(range: Span): boolean {
  return input.selectionStart >= range.start && input.selectionEnd <= range.end;
}

setupFormulaTools({
  input, getDraft, validate, edit: editSource, canEdit, showError: error => render(error),
  insert: insertShortcut,
});
input.addEventListener('paste', event => {
  if (!canEdit() || input.selectionStart !== 0 || input.selectionEnd !== input.value.length) {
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
  // Composition may be active in the source, picker or toolbar.
  if (event.isComposing || composing || event.keyCode === 229 || input.readOnly) {
    return;
  }
  if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey) return;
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
  if (!target || draftRevision !== message.draftRevision) {
    const restored = !target && restoredDraft && (restoredDraft.draftRevision ?? 0) === message.draftRevision
      ? restoredDraft : undefined;
    const saved = restored ?? message.initial;
    input.value = saved?.source ?? '';
    previousSource = input.value;
    mode = saved?.mode ?? 'inline';
    environments = restored?.environments ?? [];
    undo.length = redo.length = 0;
    draftRevision = message.draftRevision;
  }
  closeCompletion();
  shortcutTabStop = undefined;
  target = message.target;
  targetRevision = message.targetRevision;
  document.querySelector('#target')!.textContent = target.file + ' · 第 ' + target.line + ' 行';
  document.querySelector<HTMLElement>('#notice')!.hidden = target.mathEnabled;
  submit.textContent = target.replace ? '替换' : '插入';
  render(message.error, message.busy);
  input.focus();
});

vscode.postMessage({ type: 'ready' });
