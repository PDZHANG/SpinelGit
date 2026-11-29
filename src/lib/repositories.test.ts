import { describe, expect, it } from 'vitest';
import { MAX_RECENT_REPOSITORIES, parseRepositories, rememberRepository } from './repositories';

describe('repository catalog storage', () => {
  it('rejects malformed records and keeps distinct paths with the same name', () => {
    for (const raw of ['{broken', '[]', 'null', '{"version":2,"repositories":[]}'])
      expect(parseRepositories(raw)).toEqual([]);
    expect(
      parseRepositories(
        JSON.stringify({
          version: 1,
          repositories: [
            null,
            { root: 3, name: 'invalid' },
            { root: '/a', name: 'same' },
            { root: '/a', name: 'duplicate' },
            { root: '/b', name: 'same' },
            { root: 'bad\0path', name: 'bad' },
          ],
        }),
      ),
    ).toEqual([
      { root: '/a', name: 'same' },
      { root: '/b', name: 'same' },
    ]);
  });
  it('normalizes aliases to the confirmed root and orders the current repository first', () => {
    expect(
      rememberRepository(
        [
          { root: '/a/nested', name: 'old' },
          { root: '/b', name: 'B' },
          { root: '/a', name: 'A' },
        ],
        { root: '/a', name: 'Updated A' },
        '/a/nested',
      ),
    ).toEqual([
      { root: '/a', name: 'Updated A' },
      { root: '/b', name: 'B' },
    ]);
  });
  it('bounds stored history while keeping the most recently opened repository', () => {
    const many = Array.from({ length: MAX_RECENT_REPOSITORIES + 10 }, (_, index) => ({
      root: `/repo-${index}`,
      name: `Repo ${index}`,
    }));
    expect(parseRepositories(JSON.stringify({ version: 1, repositories: many }))).toHaveLength(
      MAX_RECENT_REPOSITORIES,
    );
    const next = rememberRepository(many, { root: '/new', name: 'New' });
    expect(next).toHaveLength(MAX_RECENT_REPOSITORIES);
    expect(next[0].root).toBe('/new');
  });
});
