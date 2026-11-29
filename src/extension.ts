import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import { planEdit, readFormula, type Formula } from './formula';
import { isInMarkdownCode } from './markdown';
import { FormulaPanel, type FormulaTarget } from './panel';

const retry = '请在目标笔记中选好位置，重新运行“打开或编辑公式”。';
const messages = {
  openMarkdown: '请先打开 Markdown 文本编辑器。',
  choosePosition: '请将光标放在单个位置，或选中一个完整公式。',
  chooseProse: '请将公式放在 Markdown 正文中。',
  stale: '原笔记已关闭或修改。' + retry,
  readOnly: '目标笔记为只读。' + retry,
  writeFailed: '无法写入原笔记。' + retry,
  checkReadOnly: '无法写入笔记。请检查笔记是否为只读。' + retry,
};

export function activate(context: vscode.ExtensionContext): void {
  let panel: FormulaPanel | undefined;
  context.subscriptions.push(vscode.commands.registerCommand('latexlive.openFormula', () => {
    if (panel && !panel.canRetarget()) {
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'markdown' || editor.viewColumn === undefined) {
      if (panel) {
        panel.reveal();
      } else {
        void vscode.window.showInformationMessage(messages.openMarkdown);
      }
      return;
    }
    const target = resolveTarget(editor, editor.viewColumn);
    if (typeof target === 'string') {
      void vscode.window.showInformationMessage(target);
    } else if (panel) {
      panel.reveal(target);
    } else {
      panel = new FormulaPanel(context.extensionUri, target, commit);
      panel.onDidDispose(() => { panel = undefined; });
    }
  }));
}

function resolveTarget(editor: vscode.TextEditor, column: vscode.ViewColumn): FormulaTarget | string {
  const { document, selection } = editor;
  const tab = vscode.window.tabGroups.all.find(group => group.viewColumn === column)?.activeTab;
  if (!(tab?.input instanceof vscode.TabInputText) || tab.input.uri.toString() !== document.uri.toString()) {
    return messages.openMarkdown;
  }
  const span = { start: document.offsetAt(selection.start), end: document.offsetAt(selection.end) };
  const formula = selection.isEmpty ? undefined : readFormula(document.getText(selection));
  if (editor.selections.length !== 1 || (!selection.isEmpty && !formula) ||
      (formula?.mode === 'block' &&
        (selection.start.character !== 0 || !selection.end.isEqual(document.lineAt(selection.end).range.end)))) {
    return messages.choosePosition;
  }
  if (isInMarkdownCode(document.getText(), span.start, span.end)) {
    return messages.chooseProse;
  }
  return { document, version: document.version, tab, range: selection, formula };
}

async function commit(target: FormulaTarget, formula: Formula, panelIsOpen: () => boolean): Promise<string | undefined> {
  const { document, version, tab, range } = target;
  const stale = () => !panelIsOpen() || document.isClosed || document.version !== version ||
    document.languageId !== 'markdown' || !vscode.window.tabGroups.all.some(group => group.tabs.includes(tab));
  if (stale()) {
    return messages.stale;
  }
  if (vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) === false) {
    return messages.readOnly;
  }
  const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const span = { start: document.offsetAt(range.start), end: document.offsetAt(range.end) };
  const edit = planEdit(document.getText(), span, formula, eol);
  if (typeof edit === 'string') {
    return edit;
  }

  let editor: vscode.TextEditor;
  try {
    if (edit.replacement !== undefined && document.uri.scheme === 'file') {
      const file = await stat(document.uri.fsPath);
      if (stale()) {
        return messages.stale;
      }
      if ((file.mode & 0o222) === 0) {
        return messages.readOnly;
      }
    }
    editor = await vscode.window.showTextDocument(document, tab.group.viewColumn);
  } catch (error) {
    console.error('[latexlive] 无法打开或检查写入目标', error);
    return stale() ? messages.stale : messages.writeFailed;
  }
  if (editor.document !== document || stale()) {
    return messages.stale;
  }

  const { replacement, caret } = edit;
  if (replacement !== undefined) {
    const editRange = new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end));
    try {
      const applied = await editor.edit(builder => builder.replace(editRange, replacement));
      // VS Code 1.148 can report success for an editor set to read-only in the current session.
      if (!applied || document.version === version) {
        return messages.checkReadOnly;
      }
    } catch (error) {
      console.error('[latexlive] 写入失败', error);
      return messages.writeFailed;
    }
  }
  const cursor = document.positionAt(caret);
  editor.selection = new vscode.Selection(cursor, cursor);
  editor.revealRange(new vscode.Range(cursor, cursor));
}
