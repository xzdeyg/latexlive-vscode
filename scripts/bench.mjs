import assert from 'node:assert/strict';
import { isInMarkdownCode } from '../src/markdown.ts';

for (const n of [2000, 10000, 20000, 40000]) {
  const text = 'row \x60foo\x60\n'.repeat(n) + '$x$';
  const trials = Array.from({ length: 5 }, () => {
    const start = performance.now();
    assert.equal(isInMarkdownCode(text, text.length - 3, text.length), false);
    return performance.now() - start;
  });
  console.log(n, 'rows, median', trials.sort((a, b) => a - b)[2].toFixed(2), 'ms');
}
