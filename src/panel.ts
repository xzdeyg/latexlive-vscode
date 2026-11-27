import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Formula } from './formula';

export interface PanelTarget {
  file: string;
  line: number;
  replace: boolean;
  mathEnabled: boolean;
  macros: Record<string, string>;
}

export type PanelMessage = { type: 'state'; target: PanelTarget; initial?: Formula; error?: string };
export type WebviewMessage = { type: 'ready' } | { type: 'cancel' } | { type: 'submit'; formula: Formula };

export class FormulaPanel {
  private readonly panel: vscode.WebviewPanel;
  private error?: string;
  isSubmitting = false;

  constructor(
    extensionUri: vscode.Uri,
    private target: PanelTarget,
    private readonly initial: Formula | undefined,
    submit: (formula: Formula) => Promise<string | undefined>,
    onDispose: () => void,
  ) {
    const resources = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
    const panel = vscode.window.createWebviewPanel('latexlive.formula', 'LaTeX 公式', vscode.ViewColumn.Beside, {
      enableScripts: true,
      enableForms: false,
      localResourceRoots: [resources],
    });
    this.panel = panel;
    let closed = false;
    const messages = panel.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
      if (message.type === 'ready') {
        this.sendState();
      } else if (!this.isSubmitting && message.type === 'cancel') {
        panel.dispose();
      } else if (!this.isSubmitting && message.type === 'submit') {
        this.isSubmitting = true;
        try {
          this.error = await submit(message.formula);
          if (!closed) {
            if (this.error) {
              this.reveal();
            } else {
              panel.dispose();
            }
          }
        } finally {
          this.isSubmitting = false;
        }
      }
    });
    panel.onDidDispose(() => {
      closed = true;
      messages.dispose();
      onDispose();
    });
    panel.webview.html = html(panel.webview, resources);
  }

  reveal(target?: PanelTarget): void {
    if (target) {
      this.target = target;
      this.error = undefined;
    }
    this.panel.reveal();
    this.sendState();
  }

  private sendState(): void {
    const message: PanelMessage = {
      type: 'state',
      target: this.target,
      initial: this.initial,
      error: this.error,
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
