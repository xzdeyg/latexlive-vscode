# LaTeXLive for VS Code

面向 VS Code 桌面版的 Markdown 公式输入助手，支持 LaTeX 输入、常用模板、离线预览、行内和块级公式插入及选中公式修改。

## 当前进度

首版 `v0.1.0` 已发布。版本记录和 VSIX 安装包见 GitHub Releases。[首版里程碑](https://github.com/xzdeyg/latexlive-vscode/milestone/1) · [GitHub Releases](https://github.com/xzdeyg/latexlive-vscode/releases)

## 安装和使用

使用 VS Code 1.148 或更新的桌面版本。

1. 下载发布页 Assets 中的 `.vsix`，或从源码打包。在 VS Code 的扩展视图中选择“从 VSIX 安装”，打开该文件。[GitHub Releases](https://github.com/xzdeyg/latexlive-vscode/releases)
2. 在 Markdown 正文中放置光标，或选中一条完整公式。通过命令面板运行“打开或编辑公式”，也可以在 Windows 上先按 `Ctrl+K` 并松开，再按 `Ctrl+M`。
3. 输入或粘贴 LaTeX，也可点击“选择公式”，按名称、符号或 LaTeX 命令搜索模板。用 `↑`、`↓` 移动到要插入的公式，按 `Enter` 插入源码。选择行内或块级模式，预览后按 `Ctrl+Enter` 回填。`Esc` 先关闭打开的选择器，再按一次取消编辑，焦点随即回到正文，可以直接续写或再按一次 `Ctrl+K` `Ctrl+M`。新建块级公式请在段落之间的空行操作。

一次撤销即可恢复本次编辑。原笔记关闭或内容变化时，面板保留草稿。回到目标笔记选好位置，重新运行同一条命令。

### 公式与环境

- 上标、下标、分式和根号可一键插入。选择器支持按分类浏览公式预览，输入关键词会搜索全部分类。先选中一段源码再插入结构模板，可以用选区填入模板。
- “环境”支持对齐、居中、分段、长等式分行与数组列对齐。选择 `array` 时可用 `l`、`c`、`r` 指定各列对齐方式。公式字体、字号、预设颜色和自定义 RGB 可应用到源码选区。
- 可粘贴 `$…$`、`$$…$$`、`\(…\)` 或 `\[…\]` 包裹的公式。直接粘贴 `equation`、`align` 或多行 `cases` 等环境时，面板会选择块级模式。
- 回填使用 Markdown 的 `$…$` 或 `$$…$$` 语法。打开 VS Code 的 Markdown 预览即可查看公式。预览依赖 VS Code 的 `markdown.math.enabled` 设置。

## 构建与调试

使用 Node.js 24 和 npm。构建完成后，在工作区按 `F5` 启动扩展开发宿主。

```sh
npm ci
npm test
npm run build
npm run package
```

## 版本计划

| Git 标签 | 打标签的条件 |
| --- | --- |
| `plan/v0.1.0` | 需求、设计、审阅意见与版本计划已归档。 |
| `v0.1.0-alpha.1` | Windows 原型验证离线字体加载、中文输入法及提交后焦点恢复。 |
| `v0.1.0-rc.1` | 首版功能齐备，公式处理测试通过，完成 VS Code 内置预览和回填回归。 |
| `v0.1.0` | 最终 `.vsix` 在 Windows 安装并通过断网验收。GitHub Release 附扩展包和安装说明。 |

`main` 保存已验收的开发节点。每个任务使用短分支，完成对应验证后合入 `main`。发布版本从合入后的提交创建带注释的标签。首版兼容修复使用 `v0.1.x`，新增功能安排到 `v0.2.0`，按实际需求评估可视化编辑、收藏和图片识别。

## GitHub Releases

发布配置和对应版本合入 `main` 后，推送带注释的版本标签。以 `v0.1.0` 为例：

```sh
git fetch origin
git tag -a v0.1.0 origin/main -m "LaTeXLive for VS Code v0.1.0"
git push origin v0.1.0
```

标签中的数字版本必须与 `package.json` 的 `version` 一致。`vX.Y.Z-alpha.N` 和 `vX.Y.Z-rc.N` 生成标记为预发布的草稿，安装包文件名保留标签的版本后缀。

GitHub Actions 运行测试并把 `.vsix` 和发行说明放入 Release 草稿。下载草稿中的安装包，在 Windows 上完成对应阶段的验收后，点击 **Publish release**。[GitHub Releases](https://github.com/xzdeyg/latexlive-vscode/releases)

## 项目文档

- [需求分析](./需求分析.md)
- [项目规划与可行性分析](./项目规划与可行性分析.md)
- [系统设计](./系统设计.md)
- [设计审阅意见](./设计审阅意见.md)
