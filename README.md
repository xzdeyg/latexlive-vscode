# LaTeXLive for VS Code

LaTeXLive 是 VS Code 桌面版的 Markdown 公式编辑扩展。你可以在侧边面板输入 LaTeX、查看实时预览，再将公式插入正文或替换选中的公式。

## 功能

- KaTeX 和字体随扩展打包，公式预览可离线使用。
- 按名称、符号或 LaTeX 命令搜索公式模板。上标、下标、分式和根号可一键插入。
- 支持行内和块级公式，提供矩阵、分段和多行对齐等模板，也可调整公式字体、字号和颜色。

## 安装

需要 VS Code 桌面版 1.148.0 或更新的 1.x 版本。

1. 在最新发布页的 **Assets** 中下载 `latexlive-vscode-*.vsix`。[GitHub Releases](https://github.com/xzdeyg/latexlive-vscode/releases/latest)
2. 在 VS Code 的扩展视图中打开「…」菜单，选择「从 VSIX 安装…」，然后选择下载的文件。

## 快速上手

1. 打开可编辑的 Markdown 文件。在正文放置光标可插入新公式。编辑已有公式时，选中完整公式及两端的 `$` 或 `$$`。
2. 打开命令面板，运行 `LaTeXLive: 打开或编辑公式`。
3. 在侧边面板输入或粘贴 LaTeX，也可以点击「选择公式」查找模板。选择「行内」或「块级」，确认预览后点击「插入」或「替换」。

### Windows 快捷键

| 按键 | 操作 |
| --- | --- |
| 依次按 `Ctrl+K`、`Ctrl+M` | 在 Markdown 正文中打开公式面板 |
| `Ctrl+Enter` | 插入新公式或替换原公式 |
| `↑` / `↓` | 在公式搜索框中移动选项 |
| `Enter` | 搜索时将选中的模板插入源码框 |
| `Esc` | 选择器打开时关闭选择器，否则取消编辑并返回正文 |

可在 VS Code 的键盘快捷方式设置中搜索 `latexlive.openFormula`，修改打开面板的按键。

### 写入格式

在段落之间的空行新建块级公式。修改已有块级公式时，从起始定界符所在行的行首选到结束定界符所在行的行尾。

扩展写入的行内公式和块级公式采用下面的 Markdown 格式。

```markdown
行内公式 $a^2 + b^2 = c^2$。

$$
\int_0^1 x^2\,\mathrm{d}x = \frac{1}{3}
$$
```

在 VS Code 的内置 Markdown 预览中查看公式时，请启用 `markdown.math.enabled`。

## 从源码构建

需要 Node.js 24 和 npm。

```sh
git clone https://github.com/xzdeyg/latexlive-vscode.git
cd latexlive-vscode
npm ci
npm test
npm run build
```

构建完成后，在 VS Code 中打开项目目录并按 `F5`，启动扩展开发宿主。

在项目根目录运行 `npm run package` 会构建扩展，并生成 `latexlive-vscode-<版本>.vsix`。

## 反馈

报告问题时，请附上操作系统、VS Code 版本、扩展版本和复现步骤。涉及公式输入或回填的问题，请提供一段可复现的 Markdown 或 LaTeX。[提交 Issue](https://github.com/xzdeyg/latexlive-vscode/issues)
