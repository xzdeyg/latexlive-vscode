import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Formula } from './formula';

export interface FormulaTarget {
  document: vscode.TextDocument;
  version: number;
  tab: vscode.Tab;
  range: vscode.Range;
  formula?: Formula;
}

interface PanelTarget {
  file: string;
  line: number;
  replace: boolean;
  mathEnabled: boolean;
  macros: Record<string, string>;
}

export type PanelMessage = {
  type: 'state';
  target: PanelTarget;
  targetRevision: number;
  draftRevision: number;
  busy: boolean;
  initial?: Formula;
  error?: string;
};
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'cancel' }
  | { type: 'submit'; targetRevision: number; formula: Formula };

type Commit = (target: FormulaTarget, formula: Formula, panelIsOpen: () => boolean) => Promise<string | undefined>;

export class FormulaPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly commit: Commit;
  private target: FormulaTarget;
  private targetRevision = 0;
  private draftRevision = 0;
  private disposed = false;
  private isSubmitting = false;
  private isChoosingTarget = false;
  private submissionError?: string;

  constructor(extensionUri: vscode.Uri, target: FormulaTarget, commit: Commit) {
    this.target = target;
    this.commit = commit;
    const resources = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
    const panel = vscode.window.createWebviewPanel('latexlive.formula', 'LaTeX 公式', vscode.ViewColumn.Beside, {
      enableScripts: true,
      enableForms: false,
      localResourceRoots: [resources],
    });
    this.panel = panel;
    const messages = panel.webview.onDidReceiveMessage((message: WebviewMessage) => this.receive(message));
    panel.onDidDispose(() => {
      this.disposed = true;
      messages.dispose();
    });
    panel.webview.html = html(panel.webview, resources);
  }

  get onDidDispose(): vscode.Event<void> {
    return this.panel.onDidDispose;
  }

  canRetarget(): boolean {
    return !this.isSubmitting && !this.isChoosingTarget;
  }

  async reveal(target?: FormulaTarget): Promise<void> {
    if (target?.formula && (target.document !== this.target.document || !target.range.isEqual(this.target.range) ||
        target.formula.source !== this.target.formula?.source || target.formula.mode !== this.target.formula.mode)) {
      const load = '载入所选公式';
      const keep = '保留草稿并切换';
      this.isChoosingTarget = true;
      try {
        const choice = await vscode.window.showWarningMessage('要切换到选中的公式吗？', {
          modal: true,
          detail: '载入会替换面板里的草稿。保留草稿会切换目标，仍需在面板中确认替换。',
        }, load, keep);
        if (choice === load) this.draftRevision++;
        if (!choice) target = undefined;
      } finally {
        this.isChoosingTarget = false;
      }
    }
    if (this.disposed) return;
    if (target) {
      this.target = target;
      this.targetRevision++;
      this.submissionError = undefined;
    }
    this.panel.reveal();
    this.sendState();
  }

  private async receive(message: WebviewMessage): Promise<void> {
    if (message.type === 'ready') {
      this.sendState();
      return;
    }
    if (!this.canRetarget()) {
      return;
    }
    if (message.type === 'cancel') {
      await this.dismiss();
      return;
    }
    if (message.targetRevision !== this.targetRevision) {
      this.sendState();
      return;
    }

    this.submissionError = undefined;
    this.isSubmitting = true;
    try {
      this.submissionError = await this.commit(this.target, message.formula, () => !this.disposed);
    } catch (cause) {
      console.error('[latexlive] 提交公式时发生意外错误', cause);
      this.submissionError = '公式提交发生错误。草稿已保留。';
    } finally {
      this.isSubmitting = false;
    }
    if (this.disposed) {
      return;
    }
    if (this.submissionError) {
      this.panel.reveal();
      this.sendState();
    } else {
      this.panel.dispose();
    }
  }

  /** 关闭面板并把键盘焦点交回原笔记。 */
  private async dismiss(): Promise<void> {
    const { document, tab } = this.target;
    // 面板消失后它的编辑组也随之消失，所以先记下笔记所在的分组。
    const column = vscode.window.tabGroups.all.find(group => group.tabs.includes(tab))?.viewColumn;
    this.panel.dispose();
    if (column === undefined || document.isClosed) {
      return;
    }
    try {
      // VS Code 只把焦点还给工作台，不还给编辑器：必须重新显示笔记，
      // 否则 editorTextFocus 为假，Ctrl+K Ctrl+M 会提示快捷键组合未绑定。
      await vscode.window.showTextDocument(document, { viewColumn: column, preserveFocus: false });
    } catch (error) {
      console.error('[latexlive] 无法把焦点交回原笔记', error);
    }
  }

  private sendState(): void {
    const { document, range, formula } = this.target;
    const math = vscode.workspace.getConfiguration('markdown.math', document.uri);
    const message: PanelMessage = {
      type: 'state',
      target: {
        file: vscode.workspace.asRelativePath(document.uri),
        line: range.start.line + 1,
        replace: !range.isEmpty,
        macros: math.get<Record<string, string>>('macros', {}),
        mathEnabled: math.get('enabled', true),
      },
      targetRevision: this.targetRevision,
      draftRevision: this.draftRevision,
      initial: formula,
      busy: this.isSubmitting,
      error: this.submissionError,
    };
    void this.panel.webview.postMessage(message);
  }
}

function html(webview: vscode.Webview, resources: vscode.Uri): string {
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(resources, name));
  const nonce = randomBytes(16).toString('base64');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource};
                 style-src-attr 'unsafe-inline'; font-src ${webview.cspSource};">
  <link rel="stylesheet" href="${asset('katex.min.css')}">
  <link rel="stylesheet" href="${asset('styles.css')}">
  <title>LaTeX 公式</title>
</head>
<body>
  <main>
    <div class="header">
      <h1>LaTeX 公式</h1>
      <div class="mode" role="group" aria-label="公式类型">
        <button type="button" data-mode="inline" aria-pressed="true">行内</button>
        <button type="button" data-mode="block" aria-pressed="false">块级</button>
      </div>
    </div>
    <p id="target" class="target"></p>
    <fieldset id="formula-tools" class="formula-tools" aria-label="公式工具">
      <div class="tool-row shortcut-bar">
        <button type="button" id="open-formula-picker" class="picker-trigger" aria-haspopup="dialog"
                aria-controls="formula-picker">
          <span class="search-icon" aria-hidden="true"></span>选择公式
        </button>
        <div id="quick-templates" class="quick-templates" role="group" aria-label="常用公式"></div>
      </div>
      <div class="tool-row">
        <select id="environment" aria-label="公式环境"></select>
        <label id="array-columns" class="tool-field" hidden>
          列对齐 <input id="columns" type="text" value="cc" size="5" spellcheck="false" title="l 左对齐，c 居中，r 右对齐">
        </label>
        <button id="apply-environment" type="button" hidden>应用环境</button>
        <select id="math-font" aria-label="公式字体"></select>
        <select id="math-size" aria-label="公式字号"></select>
        <select id="math-color" aria-label="公式颜色"></select>
      </div>
      <div id="custom-color" class="tool-row" hidden>
        <label for="color-value">自定义 RGB</label>
        <input id="color-value" type="text" placeholder="#3366CC 或 51, 102, 204" spellcheck="false">
        <button id="apply-color" type="button">应用颜色</button>
      </div>
    </fieldset>
    <div class="section-heading">
      <label for="source">LaTeX 源码</label>
      <select id="source-zoom" aria-label="源码显示缩放"></select>
    </div>
    <div class="source-editor">
      <textarea id="source" spellcheck="false" aria-describedby="feedback"
                aria-autocomplete="list" aria-controls="source-completions"></textarea>
      <div id="formula-completion" class="formula-completion" hidden>
        <div id="source-completions" role="listbox" aria-label="公式补全候选" tabindex="-1"></div>
        <div class="completion-keys"><kbd>↑</kbd> <kbd>↓</kbd> 选择　<kbd>Tab</kbd> 补全</div>
      </div>
    </div>
    <p id="completion-empty" role="status" hidden>无匹配候选。请修改关键词或按 Esc 退出补全。</p>
    <p id="feedback" class="feedback" role="status"></p>
    <div class="section-heading">
      <h2 id="preview-heading">公式预览</h2>
      <select id="preview-zoom" aria-label="预览显示缩放"></select>
    </div>
    <div id="preview" role="region" aria-labelledby="preview-heading"></div>
    <p id="notice" class="notice" hidden>VS Code 的 Markdown 数学预览已关闭。</p>
    <footer>
      <button type="button" id="cancel" class="secondary">取消</button>
      <button type="button" id="submit" class="primary" title="Ctrl+Enter" disabled>插入</button>
    </footer>
  </main>
  <dialog id="formula-picker" class="formula-picker" aria-labelledby="picker-title">
    <div class="picker-heading">
      <h2 id="picker-title">选择公式</h2>
      <button type="button" id="close-formula-picker" class="picker-close" aria-label="关闭公式选择器">×</button>
    </div>
    <div class="picker-search">
      <span class="search-icon" aria-hidden="true"></span>
      <input type="search" id="template-search" role="combobox" aria-label="搜索公式" aria-autocomplete="list"
             aria-controls="template-results" aria-expanded="true" aria-describedby="picker-keys"
             placeholder="搜索名称、符号或 LaTeX 命令" autocomplete="off" spellcheck="false" autofocus>
    </div>
    <div id="template-categories" class="picker-categories" role="group" aria-label="按分类浏览公式"></div>
    <div class="picker-results" tabindex="-1">
      <div id="template-results" role="listbox" aria-label="公式模板"></div>
      <p id="template-empty" class="picker-empty" role="status" hidden>没有匹配的公式。试试其他名称、符号或命令。</p>
    </div>
    <div class="picker-footer">
      <span id="picker-keys"><kbd>↑</kbd> <kbd>↓</kbd> 选择　<kbd>Enter</kbd> 插入　<kbd>Esc</kbd> 关闭</span>
      <span id="template-count" role="status"></span>
    </div>
  </dialog>
  <script nonce="${nonce}" src="${asset('main.js')}" defer></script>
</body>
</html>`;
}
