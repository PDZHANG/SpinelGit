import { describe, expect, it } from 'vitest';
import { diffStats, parseDiff } from './diff';

describe('unified patch parsing', () => {
  it('preserves file-like content inside hunks and resets both line counters', () => {
    const lines = parseDiff(
      '--- a/file\n+++ b/file\n@@ -2,2 +2,2 @@\n same\n--- old\n+++ new\n@@ -20,0 +21 @@\n+last\n\\ No newline at end of file\n',
    );
    expect(lines).toEqual([
      { kind: 'hunk', content: '@@ -2,2 +2,2 @@' },
      { kind: 'context', content: 'same', oldNumber: 2, newNumber: 2 },
      { kind: 'deletion', content: '-- old', oldNumber: 3 },
      { kind: 'addition', content: '++ new', newNumber: 3 },
      { kind: 'hunk', content: '@@ -20,0 +21 @@' },
      { kind: 'addition', content: 'last', newNumber: 21 },
      { kind: 'notice', content: 'No newline at end of file' },
    ]);
    expect(diffStats(lines)).toEqual({ additions: 2, deletions: 1 });
  });

  it('does not treat binary metadata as text changes', () => {
    expect(parseDiff('Binary files a/icon.png and b/icon.png differ')).toEqual([]);
  });
});
