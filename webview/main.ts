import katex from 'katex';
import { readFormula, type Formula } from '../src/formula';
import type { PanelMessage, WebviewMessage } from '../src/panel';

declare function acquireVsCodeApi<T>(): {
  getState(): T | undefined;
  setState(state: T): void;
  postMessage(message: WebviewMessage): void;
};

const vscode = acquireVsCodeApi<Formula>();
const restoredDraft = vscode.getState();
const input = document.querySelector<HTMLTextAreaElement>('#source')!;
const preview = document.querySelector<HTMLElement>('#preview')!;
const feedback = document.querySelector<HTMLElement>('#feedback')!;
const submit = document.querySelector<HTMLButtonElement>('#submit')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
const templateList = document.querySelector<HTMLElement>('#templates')!;
const templates = [
  ['上标', 'x^{□}'],
  ['下标', 'x_{□}'],
  ['分式', '\\frac{□}{b}'],
  ['根号', '\\sqrt{□}'],
  ['求和', '\\sum_{□=1}^{n} a_i'],
  ['积分', '\\int_{□}^{b} f(x)\\,dx'],
  ['矩阵', '\\begin{pmatrix}□ & b \\\\ c & d\\end{pmatrix}'],
];

let target: PanelMessage['target'] | undefined;
let mode: Formula['mode'] = 'inline';
let composing = false;

function updateControls(busy: boolean, canSubmit: boolean): void {
  submit.disabled = busy || !canSubmit;
  for (const button of modeButtons) {
    button.disabled = busy;
  }
  for (const button of templateList.querySelectorAll('button')) {
    button.disabled = busy;
  }
  cancel.disabled = busy;
  input.readOnly = busy;
}

function render(error?: string, busy = input.readOnly): void {
  const source = input.value;
  vscode.setState({ source, mode });
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  preview.replaceChildren();
  let previewError: string | undefined;
  if (target && source.trim()) {
    if (mode === 'inline' && /[\r\n]/.test(source)) {
      previewError = '多行公式请使用块级模式。';
    } else {
      try {
        katex.render(source, preview, {
          displayMode: mode === 'block',
          // KaTeX writes \gdef macros into this object. Each preview gets a clean copy.
          macros: { ...target.macros },
          trust: false,
          throwOnError: true,
        });
      } catch (cause) {
        previewError = cause instanceof Error ? cause.message : '无法预览这个公式。';
      }
    }
  }
  feedback.textContent = previewError ?? error ?? '';
  updateControls(busy, Boolean(target && source.trim() && !previewError));
}

for (const [label, source] of templates) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => {
    const start = input.selectionStart;
    const placeholder = source.indexOf('□');
    input.setRangeText(source.replace('□', 'a'), start, input.selectionEnd, 'end');
    input.focus();
    input.setSelectionRange(start + placeholder, start + placeholder + 1);
    render();
  });
  templateList.append(button);
}

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    mode = button.dataset.mode === 'block' ? 'block' : 'inline';
    render();
  });
}

function apply(): void {
  if (!submit.disabled && !composing) {
    updateControls(true, false);
    vscode.postMessage({ type: 'submit', formula: { source: input.value, mode } });
  }
}

input.addEventListener('input', () => render());
input.addEventListener('compositionstart', () => { composing = true; });
input.addEventListener('compositionend', () => { composing = false; });
input.addEventListener('paste', event => {
  if (input.selectionStart !== 0 || input.selectionEnd !== input.value.length) {
    return;
  }
  const pasted = readFormula(event.clipboardData?.getData('text/plain').trim() ?? '');
  if (pasted) {
    event.preventDefault();
    input.setRangeText(pasted.source, 0, input.value.length, 'end');
    mode = pasted.mode;
    render();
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
    mode = saved?.mode ?? 'inline';
  }
  target = message.target;
  document.querySelector('#target')!.textContent = target.file + ' · 第 ' + target.line + ' 行';
  document.querySelector<HTMLElement>('#notice')!.hidden = target.mathEnabled;
  submit.textContent = target.replace ? '替换' : '插入';
  render(message.error, message.busy);
  input.focus();
});

vscode.postMessage({ type: 'ready', needsInitial: !restoredDraft });
