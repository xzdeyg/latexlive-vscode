import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import { isInMarkdownCode, planEdit, readFormula, type Formula, type Span } from './formula';
import { FormulaPanel, type PanelTarget } from './panel';

interface Target {
  document: vscode.TextDocument;
  version: number;
  column: vscode.ViewColumn;
  span: Span;
}

const choosePosition = '请将光标放在单个位置，或选中一个完整公式。';
const retry = '请在目标笔记中选好位置，重新运行“打开或编辑公式”。';

export function activate(context: vscode.ExtensionContext): void {
  let panel: FormulaPanel | undefined;
  let target: Target;

  context.subscriptions.push(vscode.commands.registerCommand('latexlive.openFormula', () => {
    if (panel?.isSubmitting) {
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'markdown' || editor.viewColumn === undefined) {
      if (panel) {
        panel.reveal();
      } else {
        void vscode.window.showInformationMessage('请先打开 Markdown 文本编辑器。');
      }
      return;
    }
    const { document, selection, viewColumn } = editor;
    const text = document.getText();
    const span = { start: document.offsetAt(selection.start), end: document.offsetAt(selection.end) };
    const initial = selection.isEmpty ? undefined : readFormula(document.getText(selection));
    const startsAtLine = document.lineAt(selection.start.line).range.start.isEqual(selection.start);
    const endsAtLine = document.lineAt(selection.end.line).range.end.isEqual(selection.end);
    if (editor.selections.length !== 1 ||
        (!selection.isEmpty && !initial) ||
        (initial?.mode === 'block' && (!startsAtLine || !endsAtLine))) {
      void vscode.window.showInformationMessage(choosePosition);
      return;
    }
    if (isInMarkdownCode(text, span.start) || isInMarkdownCode(text, span.end)) {
      void vscode.window.showInformationMessage('请将公式放在 Markdown 正文中。');
      return;
    }

    target = { document, version: document.version, column: viewColumn, span };
    const math = vscode.workspace.getConfiguration('markdown.math', document.uri);
    const display: PanelTarget = {
      file: vscode.workspace.asRelativePath(document.uri),
      line: selection.start.line + 1,
      replace: !selection.isEmpty,
      macros: math.get<Record<string, string>>('macros', {}),
      mathEnabled: math.get('enabled', true),
    };
    if (panel) {
      panel.reveal(display);
      return;
    }

    panel = new FormulaPanel(context.extensionUri, display, initial, submit, () => { panel = undefined; });
  }));

  async function submit(formula: Formula): Promise<string | undefined> {
    const currentPanel = panel;
    const { document, version, column, span } = target;
    if (!isOpen(document) || document.version !== version || document.languageId !== 'markdown') {
      return '原笔记已关闭或修改。' + retry;
    }
    if (vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) === false) {
      return '目标笔记为只读。' + retry;
    }
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const edit = planEdit(document.getText(), span, formula, eol);
    if (typeof edit === 'string') {
      return edit;
    }

    try {
      if (document.uri.scheme === 'file') {
        const file = await stat(document.uri.fsPath);
        if ((file.mode & 0o222) === 0) {
          return '目标笔记为只读。' + retry;
        }
      }
      if (panel !== currentPanel || document.version !== version || !isOpen(document)) {
        return '原笔记已关闭或修改。' + retry;
      }
      const editor = await vscode.window.showTextDocument(document, column);
      if (panel !== currentPanel || editor.document !== document || document.version !== version || !isOpen(document)) {
        return '原笔记已关闭或修改。' + retry;
      }
      const range = new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end));
      if (document.getText(range) !== edit.replacement) {
        const applied = await editor.edit(builder => builder.replace(range, edit.replacement));
        if (!applied || document.version === version) {
          return '无法写入笔记。请检查笔记是否为只读。' + retry;
        }
      }
      const cursor = document.positionAt(edit.caret);
      editor.selection = new vscode.Selection(cursor, cursor);
      editor.revealRange(new vscode.Range(cursor, cursor));
    } catch {
      return '无法写入原笔记。' + retry;
    }
  }
}

function isOpen(document: vscode.TextDocument): boolean {
  return !document.isClosed && vscode.window.tabGroups.all.some(group =>
    group.tabs.some(tab => tab.input instanceof vscode.TabInputText &&
      tab.input.uri.toString() === document.uri.toString()),
  );
}
