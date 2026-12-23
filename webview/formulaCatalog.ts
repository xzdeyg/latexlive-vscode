import type { Shortcut } from './formulaTools.ts';

const tex = String.raw;
const snippet = (label: string, template: string, example = 'x', block = false): Shortcut =>
  ({ label, template, example, block });
const commands = (entries: readonly (readonly [string, string])[]): Shortcut[] =>
  entries.map(([label, command]) => ({ label, template: '\\' + command }));
const literals = (entries: readonly string[]): Shortcut[] =>
  entries.map(label => ({ label, template: label }));

interface ShortcutGroup {
  label?: string;
  shortcuts: readonly Shortcut[];
}

interface Category {
  label: string;
  groups: readonly ShortcutGroup[];
}

function matrix(label: string, name: string, left = '', right = ''): Shortcut {
  return snippet(label, `${left}\\begin{${name}}□ & b \\\\ c & d\\end{${name}}${right}`, 'a');
}

const fractionTemplate = tex`\frac{□}{b}`;
const denominatorStart = fractionTemplate.lastIndexOf('b');
const fraction: Shortcut = {
  ...snippet('分式', fractionTemplate, 'a'),
  nextPlaceholder: { start: denominatorStart, end: denominatorStart + 1 },
};
const root = snippet('根号', tex`\sqrt{□}`, 'a');
const superscript = snippet('上标', 'x^{□}', 'a');
const subscript = snippet('下标', 'x_{□}', 'a');
const limit = snippet('极限', tex`\lim_{x \to □} f(x)`, 'a');
const binomial = snippet('二项式', tex`\binom{□}{k}`, 'n');
const roundMatrix = matrix('矩阵', 'pmatrix');
const piecewise = snippet('分段函数', tex`\begin{cases}
□, & x \ge 0 \\
0, & x < 0
\end{cases}`, 'x', true);
const alignedEquations = snippet('多行对齐', tex`\begin{align*}
f(x) &= □ \\
g(x) &= b
\end{align*}`, 'a', true);

export const quickShortcuts = [superscript, subscript, fraction, root] as const;

const integrals = [
  ['积分', 'int', 'a', tex`\,\mathrm{d}x`], ['二重积分', 'iint', 'D', tex`\,\mathrm{d}A`],
  ['三重积分', 'iiint', 'V', tex`\,\mathrm{d}V`], ['闭合曲线积分', 'oint', 'C', tex`\,\mathrm{d}z`],
] as const;

const largeOperators = [
  ['求和', 'sum', 'x_i'], ['连乘', 'prod', 'x_i'], ['余积', 'coprod', 'X_i'],
  ['大并集', 'bigcup', 'A_i'], ['大交集', 'bigcap', 'A_i'], ['大析取', 'bigvee', 'P_i'], ['大合取', 'bigwedge', 'P_i'],
] as const;

const trigonometric = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc'] as const;
const hyperbolic = ['sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'] as const;
const functions = (names: readonly string[], named: readonly string[], exponent = ''): Shortcut[] =>
  names.map(name => snippet(name + (exponent ? '⁻¹' : ''),
    (named.includes(name) ? '\\operatorname{' + name + '}' : '\\' + name) + exponent + '{□}'));

export const categories: readonly Category[] = [
  { label: '常用', groups: [{ shortcuts: [
    ...quickShortcuts, snippet('求和', tex`\sum_{□=1}^{n} a_i`, 'i'),
    snippet('积分', tex`\int_{□}^{b} f(x)\,\mathrm{d}x`, 'a'), roundMatrix,
    { label: '希腊字母 α', template: tex`\alpha` }, limit, binomial, piecewise, alignedEquations,
  ] }] },
  { label: '常用符号', groups: [
    { label: '运算符', shortcuts: [
      ...literals(['+', '-']),
      ...commands([
        ['×', 'times'], ['÷', 'div'], ['±', 'pm'], ['∓', 'mp'], ['◁', 'triangleleft'], ['▷', 'triangleright'],
        ['·', 'cdot'], ['∖', 'setminus'], ['⋆', 'star'], ['∗', 'ast'], ['∪', 'cup'], ['∩', 'cap'],
        ['⊔', 'sqcup'], ['⊓', 'sqcap'], ['∨', 'vee'], ['∧', 'wedge'], ['∘', 'circ'], ['•', 'bullet'],
        ['⊕', 'oplus'], ['⊖', 'ominus'], ['⊙', 'odot'], ['⊘', 'oslash'], ['⊗', 'otimes'], ['◯', 'bigcirc'],
        ['⋄', 'diamond'], ['⊎', 'uplus'], ['△', 'bigtriangleup'], ['▽', 'bigtriangledown'],
        ['⊲', 'lhd'], ['⊳', 'rhd'], ['⊴', 'unlhd'], ['⊵', 'unrhd'], ['⨿', 'amalg'], ['≀', 'wr'],
        ['†', 'dagger'], ['‡', 'ddagger'],
      ]),
    ] },
    { label: '关系符', shortcuts: [
      ...literals(['<', '>', '=']),
      ...commands([
        ['≤', 'le'], ['≥', 'ge'], ['≠', 'ne'], ['≡', 'equiv'], ['≪', 'll'], ['≫', 'gg'], ['≐', 'doteq'],
        ['≺', 'prec'], ['≻', 'succ'], ['∼', 'sim'], ['⪯', 'preceq'], ['⪰', 'succeq'], ['≃', 'simeq'],
        ['≈', 'approx'], ['⊂', 'subset'], ['⊃', 'supset'], ['⊆', 'subseteq'], ['⊇', 'supseteq'],
        ['⊏', 'sqsubset'], ['⊐', 'sqsupset'], ['⊑', 'sqsubseteq'], ['⊒', 'sqsupseteq'],
        ['≅', 'cong'], ['⋈', 'bowtie'], ['⨝', 'Join'], ['∝', 'propto'], ['∈', 'in'], ['∋', 'ni'], ['∉', 'notin'],
        ['⊢', 'vdash'], ['⊣', 'dashv'], ['⊨', 'models'], ['∣', 'mid'], ['∥', 'parallel'], ['⊥', 'perp'],
        ['⌣', 'smile'], ['⌢', 'frown'], ['≍', 'asymp'],
      ]),
      ...literals([':']),
    ] },
    { label: '箭头', shortcuts: commands([
      ['←', 'leftarrow'], ['→', 'to'], ['⟵', 'longleftarrow'], ['⟶', 'longrightarrow'],
      ['↑', 'uparrow'], ['↓', 'downarrow'], ['↕', 'updownarrow'], ['↔', 'leftrightarrow'],
      ['⇑', 'Uparrow'], ['⇓', 'Downarrow'], ['⇕', 'Updownarrow'], ['⟷', 'longleftrightarrow'],
      ['⇐', 'Leftarrow'], ['⟸', 'Longleftarrow'], ['⇒', 'Rightarrow'], ['⟹', 'Longrightarrow'],
      ['⇔', 'Leftrightarrow'], ['⟺', 'Longleftrightarrow'], ['↦', 'mapsto'], ['⟼', 'longmapsto'],
      ['↗', 'nearrow'], ['↘', 'searrow'], ['↙', 'swarrow'], ['↖', 'nwarrow'], ['↩', 'hookleftarrow'],
      ['↪', 'hookrightarrow'], ['⇌', 'rightleftharpoons'], ['⇔（充要）', 'iff'],
      ['↼', 'leftharpoonup'], ['⇀', 'rightharpoonup'], ['↽', 'leftharpoondown'], ['⇁', 'rightharpoondown'],
    ]) },
    { label: '量词与其他符号', shortcuts: commands([
      ['∴', 'therefore'], ['∵', 'because'], ['…', 'ldots'], ['⋯', 'cdots'], ['⋮', 'vdots'], ['⋱', 'ddots'],
      ['∀', 'forall'], ['∃', 'exists'], ['∄', 'nexists'], ['¬', 'neg'], ['′', 'prime'], ['∅', 'emptyset'],
      ['∞', 'infty'], ['∇', 'nabla'], ['△', 'triangle'], ['□', 'square'], ['◊', 'lozenge'],
      ['⊤', 'top'], ['⊥（逻辑）', 'bot'], ['∠', 'angle'], ['∡', 'measuredangle'], ['∢', 'sphericalangle'],
      ['✓', 'checkmark'], ['♢', 'diamondsuit'], ['♡', 'heartsuit'], ['♣', 'clubsuit'], ['♠', 'spadesuit'],
      ['♭', 'flat'], ['♮', 'natural'], ['♯', 'sharp'],
    ]) },
  ] },
  { label: '希腊字母', groups: [
    { label: '小写', shortcuts: commands([
      ['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ϵ', 'epsilon'], ['ζ', 'zeta'],
      ['η', 'eta'], ['θ', 'theta'], ['ι', 'iota'], ['κ', 'kappa'], ['λ', 'lambda'], ['μ', 'mu'],
      ['ν', 'nu'], ['ξ', 'xi'], ['ο', 'omicron'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'],
      ['τ', 'tau'], ['υ', 'upsilon'], ['φ', 'phi'], ['χ', 'chi'], ['ψ', 'psi'], ['ω', 'omega'],
    ]) },
    { label: '大写', shortcuts: commands([
      ['Α', 'Alpha'], ['Β', 'Beta'], ['Γ', 'Gamma'], ['Δ', 'Delta'], ['Ε', 'Epsilon'], ['Ζ', 'Zeta'],
      ['Η', 'Eta'], ['Θ', 'Theta'], ['Ι', 'Iota'], ['Κ', 'Kappa'], ['Λ', 'Lambda'], ['Μ', 'Mu'],
      ['Ν', 'Nu'], ['Ξ', 'Xi'], ['Ο', 'Omicron'], ['Π', 'Pi'], ['Ρ', 'Rho'], ['Σ', 'Sigma'],
      ['Τ', 'Tau'], ['Υ', 'Upsilon'], ['Φ', 'Phi'], ['Χ', 'Chi'], ['Ψ', 'Psi'], ['Ω', 'Omega'],
    ]) },
    { label: '变体与其他字母', shortcuts: [
      ...commands([
        ['ε', 'varepsilon'], ['ϑ', 'vartheta'], ['ϰ', 'varkappa'], ['ϖ', 'varpi'],
        ['ϱ', 'varrho'], ['ς', 'varsigma'], ['ϕ / φ 变体', 'varphi'], ['ℏ', 'hbar'], ['ı', 'imath'], ['ȷ', 'jmath'],
        ['ℓ', 'ell'], ['ℜ', 'Re'], ['ℑ', 'Im'], ['ℵ', 'aleph'], ['ℶ', 'beth'], ['ℷ', 'gimel'], ['ℸ', 'daleth'],
        ['℘', 'wp'], ['℧', 'mho'], ['∂', 'partial'], ['ð', 'eth'], ['϶', 'backepsilon'], ['Ⓢ', 'circledS'], ['§', 'S'],
      ]),
      snippet('黑板粗体', tex`\mathbb{□}`, 'R'), snippet('手写体', tex`\mathcal{□}`, 'F'),
      snippet('德文尖角体', tex`\mathfrak{□}`, 'g'), snippet('正体', tex`\mathrm{□}`, 'd'),
      snippet('定义等号', tex`\overset{\mathrm{def}}{=} □`),
    ] },
  ] },
  { label: '分数微分', groups: [
    { label: '分式与微分', shortcuts: [
      fraction, snippet('行内小分式', tex`\tfrac{□}{b}`, 'a'),
      snippet('微分', tex`\mathrm{d}□`, 't'), snippet('导数分式', tex`\frac{\mathrm{d}□}{\mathrm{d}x}`, 'y'),
      snippet('偏微分', tex`\partial{□}`, 't'), snippet('偏导', tex`\frac{\partial □}{\partial x}`, 'f'),
      snippet('梯度', tex`\nabla{□}`, tex`\psi`),
      snippet('混合偏导', tex`\frac{\partial^2 □}{\partial x_1\partial x_2}`, 'f'),
      snippet('嵌套分式', tex`\frac{1}{□+\frac{7}{b+\frac{2}{9}}}`, 'a'),
      snippet('连分式', tex`a_0+\cfrac{1}{□+\cfrac{1}{a_2+\cfrac{1}{a_3}}}`, 'a_1'),
    ] },
    { label: '导数', shortcuts: [
      snippet('一阶导数', "{□}'", 'f'), snippet('二阶导数', "{□}''", 'f'),
      snippet('高阶导数', '{□}^{(n)}', 'f'), snippet('高阶导数分式', tex`\frac{\mathrm{d}^n □}{\mathrm{d}x^n}`, 'y'),
      snippet('单点', tex`\dot{□}`), snippet('双点', tex`\ddot{□}`),
    ] },
    { label: '模算术', shortcuts: [
      snippet('取模', tex`□\bmod b`, 'a'), snippet('同余', tex`□\equiv b\pmod m`, 'a'),
      snippet('最大公约数', tex`\gcd(□, n)`, 'm'), snippet('最小公倍数', tex`\operatorname{lcm}(□,n)`, 'm'),
    ] },
  ] },
  { label: '根式角标', groups: [
    { label: '根式与角标', shortcuts: [
      root, snippet('n 次根', tex`\sqrt[n]{□}`), superscript, subscript,
      snippet('右上下标', tex`{□}_{i}^{2}`), snippet('左上下标', tex`{}_{a}^{b}{□}`, 'X'),
      snippet('两侧及正上下标', tex`\overset{b}{\underset{a}{{}_{1}^{2}{□}_{3}^{4}}}`, 'X'),
    ] },
    { label: '重音与标注', shortcuts: [
      ...([
        ['帽子', 'hat'], ['倒帽', 'check'], ['重音', 'grave'], ['尖音', 'acute'], ['波浪', 'tilde'], ['短音', 'breve'],
        ['短横', 'bar'], ['向量', 'vec'], ['单点', 'dot'], ['双点', 'ddot'], ['删除线', 'cancel'],
        ['长波浪', 'widetilde'], ['长帽', 'widehat'], ['上左箭头', 'overleftarrow'], ['上右箭头', 'overrightarrow'],
        ['上横线', 'overline'], ['下横线', 'underline'], ['弧线', 'overgroup'], ['双向箭头', 'overleftrightarrow'],
      ] as const).map(([label, command]) => snippet(label, '\\' + command + '{□}',
        /^(?:wide|over|under)/.test(command) ? 'AB' : 'x')),
      snippet('角度', tex`□^{\circ}`, '37'), snippet('上括注', tex`\overbrace{□}^{n}`, 'a+b'),
      snippet('下括注', tex`\underbrace{□}_{n}`, 'a+b'), snippet('上方标注', tex`\overset{a}{□}`, 'ABC'),
      snippet('下方标注', tex`\underset{a}{□}`, 'ABC'),
      snippet('标注左箭头', tex`\xleftarrow{□}`, 'a'), snippet('标注右箭头', tex`\xrightarrow{□}`, 'a'),
      snippet('双标注左箭头', tex`\xleftarrow[b]{□}`, 'a'), snippet('双标注右箭头', tex`\xrightarrow[b]{□}`, 'a'),
    ] },
  ] },
  { label: '极限对数', groups: [
    { label: '极限', shortcuts: [
      limit, snippet('趋于零', tex`\lim_{x\to0} □`, 'f(x)'), snippet('趋于无穷', tex`\lim_{x\to\infty} □`, 'f(x)'),
      snippet('右侧下限', tex`\lim\nolimits_{x\to0} □`, 'f(x)'),
      snippet('带条件的最大值', tex`\max\limits_{x\in A} □`, 'f(x)'),
      snippet('带条件的最小值', tex`\min\limits_{x\in A} □`, 'f(x)'),
    ] },
    { label: '对数与指数', shortcuts: [
      snippet('指定底数', tex`\log_a{□}`), snippet('常用对数', tex`\lg{□}`),
      snippet('自然对数', tex`\ln{□}`), snippet('指数函数', tex`\exp{□}`),
    ] },
    { label: '界限与算子', shortcuts: functions(['min', 'max', 'sup', 'inf', 'lim', 'limsup', 'liminf', 'dim', 'ker'], []) },
  ] },
  { label: '三角函数', groups: [
    { label: '三角函数', shortcuts: functions(trigonometric, []) },
    { label: '反三角函数', shortcuts: [
      ...functions(trigonometric, [], '^{-1}'),
      ...functions(['arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc'], ['arccot', 'arcsec', 'arccsc']),
    ] },
    { label: '双曲函数', shortcuts: functions(hyperbolic, ['sech', 'csch']) },
    { label: '反双曲函数', shortcuts: functions(hyperbolic, ['sech', 'csch'], '^{-1}') },
  ] },
  { label: '积分运算', groups: integrals.map(([label, command, lower, differential], index) => {
    const operator = '\\' + command;
    const limits = index === 0 ? '_{a}^{b}' : '_{' + lower + '}';
    return { label, shortcuts: [
      { label: label + '符号', template: operator },
      snippet(label + '（无界限）', operator + ' □' + differential, index === 0 ? 'f(x)' : 'f'),
      snippet(label + '（界限在右）', operator + '\\nolimits' + limits + ' □' + differential, 'f'),
      snippet(label + '（界限在上下）', operator + '\\limits' + limits + ' □' + differential, 'f'),
      ...(index === 1 || index === 2 ? [
        snippet(label + '（指定上下限）', operator + '\\limits_{a}^{b} □' + differential, 'f'),
      ] : []),
    ] };
  }) },
  { label: '大型运算', groups: largeOperators.map(([label, command, expression]) => {
    const operator = '\\' + command;
    return { label, shortcuts: [
      { label: label + '符号', template: operator },
      snippet(label, operator + ' □', expression),
      snippet(label + '（界限在上下）', operator + '\\limits_{i=1}^{n} □', expression),
      snippet(label + '（界限在右）', operator + '\\nolimits_{i=1}^{n} □', expression),
    ] };
  }) },
  { label: '括号取整', groups: [
    { label: '括号与取整', shortcuts: [
      snippet('圆括号', '(□)'), snippet('方括号', '[□]'), snippet('花括号', tex`\{□\}`),
      snippet('尖括号', tex`\langle □\rangle`), snippet('绝对值', tex`\lvert □\rvert`),
      snippet('范数', tex`\lVert □\rVert`), snippet('向下取整', tex`\lfloor □\rfloor`),
      snippet('向上取整', tex`\lceil □\rceil`),
      snippet('可伸缩圆括号', tex`\left(□\right)`, tex`\frac{x}{y}`),
      snippet('可伸缩方括号', tex`\left[□\right]`), snippet('可伸缩花括号', tex`\left\{□\right\}`),
      snippet('可伸缩绝对值', tex`\left\lvert □\right\rvert`), snippet('可伸缩范数', tex`\left\lVert □\right\rVert`),
    ] },
    { label: '组合与区间', shortcuts: [
      binomial, snippet('左闭右开区间', tex`\left[□,b\right)`, 'a'),
      snippet('左开右闭区间', tex`\left(□,b\right]`, 'a'),
      snippet('左矢', tex`\left\langle □\right\rvert`, tex`\psi`),
      snippet('右矢', tex`\left\lvert □\right\rangle`, tex`\psi`),
      snippet('内积', tex`\langle □\mid\phi\rangle`, tex`\psi`),
    ] },
  ] },
  { label: '数组矩阵', groups: [
    { label: '矩阵', shortcuts: [
      { ...roundMatrix, label: '圆括号矩阵' }, matrix('方括号矩阵', 'bmatrix'), matrix('无括号矩阵', 'matrix'),
      matrix('行列式', 'vmatrix'), matrix('双竖线矩阵', 'Vmatrix'), matrix('花括号矩阵', 'Bmatrix'),
      matrix('左花括号矩阵', 'matrix', tex`\left\{`, tex`\right.`),
      matrix('右花括号矩阵', 'matrix', tex`\left.`, tex`\right\}`),
    ] },
    { label: '分段与多行', shortcuts: [
      piecewise, alignedEquations,
      snippet('嵌入式对齐', tex`\begin{aligned}
x+y &= □ \\
x-y &= 1
\end{aligned}`, '3', true),
      snippet('按列对齐数组', tex`\begin{array}{lr}
□ & b \\
c & d
\end{array}`, 'a', true),
    ] },
  ] },
];

const searchAliases: Readonly<Record<string, string>> = {
  frac: '分数 分数线 fraction',
  sqrt: '平方根 开方 radical square root',
  sum: '加总 summation',
  int: '定积分 integral',
  alpha: '阿尔法',
  beta: '贝塔',
  leftarrow: '左箭头 向左箭头',
  to: '右箭头 向右箭头',
  le: '小于等于',
  ge: '大于等于',
  ne: '不等于',
};

const catalogIndex = categories.map(category => category.groups.flatMap(group =>
  group.shortcuts.map(shortcut => {
    const commands = [...shortcut.template.matchAll(/\\begin\{([A-Za-z]+\*?)\}|\\([A-Za-z]+)/g)]
      .filter(match => match[2] !== 'end');
    const names = commands.map(([, environment, command]) => environment ?? command);
    return {
      shortcut,
      category: category.label,
      group: group.label,
      notation: commands[0]?.[0] ?? shortcut.template,
      names,
      aliases: searchAliases[names[0]] ?? '',
      label: shortcut.label.normalize('NFKC').toLowerCase(),
      key: JSON.stringify([shortcut.template, shortcut.example || 'x', Boolean(shortcut.block)]),
    };
  })),
);

type CatalogEntry = typeof catalogIndex[number][number];

function score(entry: CatalogEntry, term: string): number {
  const normalized = term.normalize('NFKC');
  const keyword = normalized.toLowerCase();
  const command = normalized.replace(/^\\/, '');
  if (entry.shortcut.label === term || entry.shortcut.template === normalized) return 8;
  if (entry.names[0] === command || entry.notation === normalized) return 7;
  if (entry.names.includes(command)) return 6;
  if (entry.label.includes(keyword) || entry.aliases.includes(keyword)) return 5;
  const explicitCommand = normalized.startsWith('\\');
  const template = explicitCommand ? entry.shortcut.template : entry.shortcut.template.toLowerCase();
  if (template.includes(explicitCommand ? normalized : keyword)) return 3;
  if (entry.category === normalized || entry.group === normalized) return 1;
  return 0;
}

export function findShortcuts(query: string, categoryIndex: number): readonly CatalogEntry[] {
  const trimmed = query.trim();
  if (!trimmed) return catalogIndex[categoryIndex];

  const terms = trimmed.split(/\s+/);
  const matches = catalogIndex.flat().flatMap(entry => {
    const scores = terms.map(term => score(entry, term));
    return scores.includes(0) ? [] : [{ entry, score: scores.reduce((total, value) => total + value, 0) }];
  });
  matches.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return matches.map(match => match.entry).filter(entry => {
    if (seen.has(entry.key)) return false;
    seen.add(entry.key);
    return true;
  });
}

export const fonts = [
  ['常规', 'mathrm', 'ABC'], ['加粗', 'mathbf', 'v'], ['粗体符号', 'boldsymbol', tex`\alpha`],
  ['斜体', 'mathit', 'ABC'], ['下划线', 'underline', 'x'], ['无衬线', 'mathsf', 'ABC'],
  ['黑板粗体', 'mathbb', 'R'], ['手写体', 'mathcal', 'F'], ['德文尖角体', 'mathfrak', 'g'],
] as const;

export const sizes = [
  ['极小', 'tiny'], ['超小', 'scriptsize'], ['小', 'small'], ['正常', 'normalsize'],
  ['大', 'large'], ['超大', 'Large'], ['特大', 'LARGE'], ['巨大', 'huge'], ['最大', 'Huge'],
] as const;

export const colors = [
  ['蓝', '#3366CC'], ['棕', '#A5522A'], ['灰', '#808080'], ['绿', '#228B22'], ['橙', '#D66C13'],
  ['桃', '#E89772'], ['紫', '#8E459F'], ['红', '#D32F2F'], ['黄褐', '#B38655'],
  ['紫罗兰', '#6941A5'], ['黄', '#C79900'],
] as const;
