export interface DiffLine {
  kind: 'context' | 'addition' | 'deletion' | 'hunk' | 'notice';
  content: string;
  oldNumber?: number;
  newNumber?: number;
}

/** Parse Git unified patches. File metadata is shown by the surrounding UI. */
export function parseDiff(patch: string): DiffLine[] {
  const result: DiffLine[] = [];
  let oldNumber = 0;
  let newNumber = 0;
  let inHunk = false;
  for (const line of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldNumber = Number(hunk[1]);
      newNumber = Number(hunk[2]);
      inHunk = true;
      result.push({ kind: 'hunk', content: line });
    } else if (inHunk && line === '\\ No newline at end of file') {
      result.push({ kind: 'notice', content: 'No newline at end of file' });
    } else if (inHunk && line.startsWith('+')) {
      result.push({ kind: 'addition', content: line.slice(1), newNumber: newNumber++ });
    } else if (inHunk && line.startsWith('-')) {
      result.push({ kind: 'deletion', content: line.slice(1), oldNumber: oldNumber++ });
    } else if (inHunk && line.startsWith(' ')) {
      result.push({
        kind: 'context',
        content: line.slice(1),
        oldNumber: oldNumber++,
        newNumber: newNumber++,
      });
    }
  }
  return result;
}

export function diffStats(lines: DiffLine[]) {
  return {
    additions: lines.filter((line) => line.kind === 'addition').length,
    deletions: lines.filter((line) => line.kind === 'deletion').length,
  };
}
