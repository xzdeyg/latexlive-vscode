import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Formula } from './formula';

export interface FormulaTarget {
  document: vscode.TextDocument;
  version: number;
  column: vscode.ViewColumn;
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
  busy: boolean;
  initial?: Formula | null;
  error?: string;
};
export type WebviewMessage =
  | { type: 'ready'; needsInitial: boolean }
  | { type: 'cancel' }
  | { type: 'submit'; formula: Formula };

type Commit = (target: FormulaTarget, formula: Formula, panelIsOpen: () => boolean) => Promise<string | undefined>;

export class FormulaPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly commit: Commit;
  private target: FormulaTarget;
  private disposed = false;
  private isSubmitting = false;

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
    return !this.isSubmitting;
  }

  reveal(target?: FormulaTarget): void {
    if (target) {
      this.target = target;
    }
    this.panel.reveal();
    this.sendState();
  }

  private async receive(message: WebviewMessage): Promise<void> {
    if (message.type === 'ready') {
      this.sendState(undefined, message.needsInitial);
      return;
    }
    if (this.isSubmitting) {
      return;
    }
    if (message.type === 'cancel') {
      this.panel.dispose();
      return;
    }

    let error: string | undefined;
    this.isSubmitting = true;
    try {
      error = await this.commit(this.target, message.formula, () => !this.disposed);
    } catch (cause) {
      console.error('[latexlive] 提交公式时发生意外错误', cause);
      error = '公式提交发生错误。草稿已保留。';
    } finally {
      this.isSubmitting = false;
    }
    if (this.disposed) {
      return;
    }
    if (error) {
      this.panel.reveal();
      this.sendState(error);
    } else {
      this.panel.dispose();
    }
  }

  private sendState(error?: string, includeInitial = false): void {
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
      busy: this.isSubmitting,
      error,
    };
    if (includeInitial) {
      message.initial = formula ?? null;
    }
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
    <div id="templates" class="templates" role="group" aria-label="公式模板"></div>
    <label for="source">LaTeX 源码</label>
    <textarea id="source" spellcheck="false" aria-describedby="feedback"></textarea>
    <p id="feedback" class="feedback" role="status"></p>
    <h2 id="preview-heading">公式预览</h2>
    <div id="preview" role="region" aria-labelledby="preview-heading"></div>
    <p id="notice" class="notice" hidden>VS Code 的 Markdown 数学预览已关闭。</p>
    <footer>
      <button type="button" id="cancel" class="secondary">取消</button>
      <button type="button" id="submit" class="primary" title="Ctrl+Enter" disabled>插入</button>
    </footer>
  </main>
  <script nonce="${nonce}" src="${asset('main.js')}" defer></script>
</body>
</html>`;
}
