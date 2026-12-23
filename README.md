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

在 LaTeX 源码框的行首、空白后或 `+`、`=` 等分隔符后输入半角 `/`。继续输入关键词可筛选候选，例如 `/frac` 或 `/分式`。用 `↑`、`↓` 选择候选，再按 `Tab` 插入。

分式插入后选中分子，填写后再按 `Tab` 跳到分母。没有匹配项时，源码保留，按退格可重新筛选，按 `Esc` 先退出补全。中文输入法选词期间，面板把按键留给输入法。

代码块、反引号代码、表格中的代码示例以及已有公式内部都受保护。要修改 `$x+(y)$`，连同两端的美元符号一起选中。切换到另一个选中公式时，可载入它、保留草稿并切换目标，或取消切换。

### Windows 快捷键

| 按键 | 操作 |
| --- | --- |
| 依次按 `Ctrl+K`、`Ctrl+M` | 在 Markdown 正文中打开公式面板 |
| `Ctrl+Enter` | 插入新公式或替换原公式 |
| `↑` / `↓` | 在公式选择器或补全列表中移动选项 |
| `Enter` | 搜索时将选中的模板插入源码框 |
| `Tab` | 优先接受补全，其次跳到下一个占位符，其余情况切换焦点 |
| `Shift+Tab` | 返回上一个控件 |
| `Ctrl+Z` / `Ctrl+Y` | 在源码框撤销或重做输入、补全、模板、环境及样式编辑。回到正文后可一次撤销回填 |
| `Esc` | 先退出当前补全、选择器或自定义颜色输入。在源码框无补全时取消编辑并返回正文 |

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

### 自动验收

- 运行 `npm run hooks:install` 为当前克隆启用提交前检查。已有自定义 Git 钩子时可手动合并 `.githooks/pre-commit`。钩子检查暂存差异，并对工作区运行 `npm run check`（单测、412 个公式入口矩阵、构建）。PR 在全新检出上额外验证打包和浏览器交互。
- `npm run bench` 输出 2 千至 4 万行连续段落各五次扫描的中位耗时。`npm run test:ui` 在离线的无头浏览器中测试面板。默认使用 Windows Edge，可将 `CHROMIUM_PATH` 设为 Chromium 可执行文件路径。
- 在 Windows 桌面运行 `npm run test:host -- <候选包.vsix> [旧版.vsix]`。在独立用户目录、扩展目录和临时笔记中安装候选包。传入第二个包时先安装旧版再升级。默认使用当前用户安装的 VS Code。测试最低版本时将 `VSCODE_EXE` 指向 1.148.0 的 `Code.exe`，必要时指定 `VSCODE_CLI` 为对应的 `resources/app/out/cli.js`。脚本仅在本机回环地址连接测试实例，报告保存在 `out/qa/`。
- 宿主支持用 `LATEXLIVE_QA_FILTER` 按正则表达式筛选场景。设 `LATEXLIVE_QA_THEME=Light Modern`、`LATEXLIVE_QA_MARKDOWN_MATH=off` 和 `LATEXLIVE_QA_FILTER=theme|shortcut, offline` 复核亮色和关闭内置数学预览的情况。
- 设置 `LATEXLIVE_QA_NATIVE_IME=1` 后单独运行宿主验收。根据提示用真实中文输入法在源码框键入半角 `/`，再输入拼音并选中“分式”。检查选词时 Tab、Esc、Enter 不会提交或关闭面板，上屏后可补全、回填并撤销。将 `LATEXLIVE_QA_NATIVE_IME` 清除后，设置 `LATEXLIVE_QA_OFFLINE=1` 和 `LATEXLIVE_QA_FILTER=shortcut, offline`，验证渲染进程离线时打开面板、加载字体及正文续写。

## 反馈

报告问题时，请附上操作系统、VS Code 版本、扩展版本和复现步骤。涉及公式输入或回填的问题，请提供一段可复现的 Markdown 或 LaTeX。[提交 Issue](https://github.com/xzdeyg/latexlive-vscode/issues)
