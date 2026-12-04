import { cleanup, repo, Repo, tempDir } from './repo';
import { after, test } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
  decodeWalkthrough, encodeWalkthrough, fetchWalkthroughCommits, missingWalkthroughCommits,
  remoteIdentity, walkthroughClones, walkthroughRequest,
} from '../walkthrough';

after(cleanup);

const CLI = path.join(__dirname, '..', 'cli.js');

test('identifies the same hosted repository over SSH and HTTPS without credentials', () => {
  assert.equal(remoteIdentity('ssh://git@github.com:22/Org/Repo.git'), 'github.com/org/repo');
  assert.equal(remoteIdentity('git@GitHub.com:org/repo.git'), 'github.com/org/repo');
  assert.equal(remoteIdentity('ssh://git@ssh.github.com:443/Org/Repo.git'), 'github.com/org/repo');
  assert.equal(remoteIdentity('https://person:secret@github.com/Org/Repo/'), 'github.com/org/repo');
  assert.equal(remoteIdentity('ssh://git@code.example:2222/Org/Repo'), 'code.example:2222/Org/Repo');
  assert.equal(remoteIdentity('file:///tmp/repo'), undefined);
  assert.equal(remoteIdentity('/tmp/repo'), undefined);
  assert.equal(remoteIdentity('https://github.com/org/repo?token=secret'), undefined);
});

test('rejects malformed links, paths outside the clone and ambiguous line ranges', () => {
  const link = { repo: 'github.com/org/repo', base: 'a'.repeat(40), head: 'b'.repeat(40) };
  const raw = (value: unknown) => 'crosscut:v1:' + Buffer.from(JSON.stringify(value)).toString('base64url');
  assert.throws(() => decodeWalkthrough('crosscut:v2:abc'), /Expected/);
  assert.throws(() => decodeWalkthrough('crosscut:v1:@@@'), /Invalid/);
  assert.throws(() => decodeWalkthrough(raw({ ...link, head: 'origin/main' })), /Invalid/);
  for (const unsafe of ['../outside.ts', '/local.ts', 'C:\\local.ts', 'src/../../outside.ts', 'src/./a.ts']) {
    assert.throws(() => decodeWalkthrough(raw({ ...link, open: { path: unsafe } })), /Invalid/);
  }
  assert.throws(() => decodeWalkthrough(raw({ ...link, open: { path: 'main.ts', lines: [4, 1] } })), /Invalid/);
  const decoded = decodeWalkthrough(raw({ ...link, worktree: '/home/author', commonDir: '/tmp/repo', ref: '--option' }));
  assert.deepEqual(decoded, { ...link, open: undefined });
});

test('opens the pushed comparison from a second clone without moving its worktree', async () => {
  const author = repo();
  const base = author.head();
  const published = tempDir();
  author.git('clone', '-q', '--bare', author.root, published);
  const review = new Repo(tempDir());
  author.git('clone', '-q', published, review.root);
  const remotelyNamed = 'git@github.com:Org/Repo.git';
  review.git('remote', 'rename', 'origin', 'upstream');
  review.git('remote', 'set-url', 'upstream', remotelyNamed);
  review.git('config', `url.file://${published}.insteadOf`, remotelyNamed);
  const other = repo();
  other.git('remote', 'add', 'origin', 'https://github.com/another/repo.git');
  author.git('remote', 'add', 'team', 'https://person:secret@github.com/org/repo');
  const head = author.commit('pushed change', { 'src/example file.ts': 'one\ntwo\nthree\n' });
  author.commit('newer change', { 'src/example file.ts': 'four\nfive\nsix\n' });
  author.git('push', '-q', published, 'main');
  review.write('README.md', 'unsaved review work\n');

  const token = execFileSync(process.execPath, [CLI, 'link', '--portable', `${base}...${head}`,
    '--remote', 'team', '--open', 'src/example file.ts:2-3'], { cwd: author.root, encoding: 'utf8' }).trim();
  const link = decodeWalkthrough(token);
  assert.equal(token, encodeWalkthrough(link));
  assert.deepEqual(link, { repo: 'github.com/org/repo', base, head, open: { path: 'src/example file.ts', lines: [2, 3] } });

  const [clone, duplicate] = await walkthroughClones([other.root, review.root, review.root], link.repo);
  assert.equal(clone.root, review.root);
  assert.deepEqual(clone.remotes, ['upstream']);
  assert.equal(duplicate, undefined);
  assert.deepEqual(await missingWalkthroughCommits(clone, link), [head]);
  const refs = review.git('show-ref');
  await fetchWalkthroughCommits(clone, 'upstream', [head]);
  assert.deepEqual(await missingWalkthroughCommits(clone, link), []);
  const request = await walkthroughRequest(clone, link);
  assert.equal(request.worktree, review.root);
  assert.equal(request.commit?.base, base);
  assert.equal(request.commit?.sha, head);
  assert.deepEqual(request.open, link.open);
  assert.equal(review.git('show', `${request.commit?.sha}:src/example file.ts`), 'one\ntwo\nthree');
  assert.equal(review.head(), base);
  assert.equal(review.git('show-ref'), refs);
  assert.equal(existsSync(path.join(review.root, '.git', 'FETCH_HEAD')), false);
  assert.equal(readFileSync(path.join(review.root, 'README.md'), 'utf8'), 'unsaved review work\n');
});

test('portable CLI requires a committed comparison in a repository', () => {
  const r = repo();
  const local = spawnSync(process.execPath, [CLI, 'link', '--portable', '--uncommitted'], { cwd: r.root, encoding: 'utf8' });
  assert.equal(local.status, 2);
  assert.match(local.stderr, /takes a commit or comparison/);
  const outside = spawnSync(process.execPath, [CLI, 'link', '--portable', 'HEAD^..HEAD'], { cwd: tempDir(), encoding: 'utf8' });
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /needs a Git repository/);
});
