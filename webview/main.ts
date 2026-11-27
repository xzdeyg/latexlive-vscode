import katex from 'katex';
import { readFormula, type Formula } from '../src/formula';
import type { PanelMessage, WebviewMessage } from '../src/panel';

declare function acquireVsCodeApi<T>(): {
  getState(): T | undefined;
  setState(state: T): void;
  postMessage(message: WebviewMessage): void;
};

const vscode = acquireVsCodeApi<Formula>();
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
let submitting = false;
let composing = false;

function setSubmitting(value: boolean): void {
  submitting = value;
  for (const button of modeButtons) {
    button.disabled = submitting;
  }
  for (const button of templateList.querySelectorAll('button')) {
    button.disabled = submitting;
  }
  cancel.disabled = submitting;
  input.readOnly = submitting;
}

function render(error?: string): void {
  const source = input.value;
  vscode.setState({ source, mode });
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  submit.disabled = true;
  feedback.textContent = error ?? '';
  preview.replaceChildren();
  if (!target || !source.trim()) {
    return;
  }
  if (mode === 'inline' && /[\r\n]/.test(source)) {
    feedback.textContent = '多行公式请使用块级模式。';
    return;
  }
  try {
    katex.render(source, preview, {
      displayMode: mode === 'block',
      macros: { ...target.macros },
      trust: false,
      throwOnError: true,
    });
    submit.disabled = submitting;
  } catch (error) {
    feedback.textContent = error instanceof Error ? error.message : '无法预览这个公式。';
  }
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
    setSubmitting(true);
    submit.disabled = true;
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
  if (event.isComposing || composing || event.keyCode === 229 || submitting) {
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
    const saved = vscode.getState() ?? message.initial;
    input.value = saved?.source ?? '';
    mode = saved?.mode ?? 'inline';
  }
  target = message.target;
  document.querySelector('#target')!.textContent = target.file + ' · 第 ' + target.line + ' 行';
  document.querySelector<HTMLElement>('#notice')!.hidden = target.mathEnabled;
  submit.textContent = target.replace ? '替换' : '插入';
  setSubmitting(false);
  render(message.error);
  input.focus();
});

vscode.postMessage({ type: 'ready' });
