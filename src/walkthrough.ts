import { git, hasRef, repoCommonDir } from './git';
import type { PresentRequest, PresentSpec } from './ipc';

const PREFIX = 'crosscut:v1:';
const MAX_TOKEN_LENGTH = 8192;
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/;
const REPO_PATH = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+$/;
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

interface Walkthrough {
  repo: string;
  base: string;
  head: string;
  open?: PresentSpec;
}

interface Clone {
  root: string;
  commonDir: string;
  remotes: string[];
}

/** Turn SSH and HTTP(S) clone URLs for the same host and path into the same credential-free key. */
export function remoteIdentity(remote: string): string | undefined {
  let host: string;
  let pathname: string;
  if (remote.includes('://')) {
    try {
      const url = new URL(remote);
      if (!['https:', 'http:', 'ssh:'].includes(url.protocol) || url.search || url.hash) return undefined;
      host = url.protocol === 'ssh:' && url.port === '22' ? url.hostname : url.host;
      if (url.protocol === 'ssh:' && host.toLowerCase() === 'ssh.github.com:443') host = 'github.com';
    pathname = url.pathname.replace(/^\//, '');
    } catch {
      return undefined;
    }
  } else {
    const scp = /^(?:[^:@/\s]+@)?([a-zA-Z0-9.-]+):([^/\s].*)$/.exec(remote);
    if (!scp || scp[1].length === 1) return undefined;
    [, host, pathname] = scp;
  }
  host = host.toLowerCase();
  pathname = pathname.replace(/\/$/, '').replace(/\.git$/, '');
  if (host === 'github.com') pathname = pathname.toLowerCase();
  const identity = `${host}/${pathname}`;
  return validRepo(identity) ? identity : undefined;
}

function validRepo(repo: unknown): repo is string {
  if (typeof repo !== 'string' || repo.length > 512) return false;
  const slash = repo.indexOf('/');
  const host = repo.slice(0, slash);
  const pathname = repo.slice(slash + 1);
  return slash > 0 && HOST.test(host) && REPO_PATH.test(pathname) && pathname.split('/').every((part) => part !== '.' && part !== '..');
}

function validStop(stop: unknown): stop is PresentSpec {
  if (!stop || typeof stop !== 'object') return false;
  const { path, lines } = stop as Partial<PresentSpec>;
  return typeof path === 'string' && path.length > 0 && path.length <= 1024 &&
    !/[\x00-\x1f\x7f\\:]/.test(path) && path.split('/').every((part) => part && part !== '.' && part !== '..') &&
    (lines === undefined || (Array.isArray(lines) && lines.length === 2 &&
      lines.every((line) => Number.isSafeInteger(line) && line > 0 && line <= 0x7fffffff) && lines[0] <= lines[1]));
}

function validate(value: unknown): Walkthrough {
  if (!value || typeof value !== 'object') throw new Error('Invalid Crosscut walkthrough link.');
  const { repo, base, head, open } = value as Partial<Walkthrough>;
  if (!validRepo(repo) || typeof base !== 'string' || !SHA.test(base) ||
    typeof head !== 'string' || !SHA.test(head) || base.length !== head.length || (open !== undefined && !validStop(open))) {
    throw new Error('Invalid repository, commit IDs, or file range in Crosscut walkthrough link.');
  }
  // Copy the understood fields only. A pasted link cannot supply a local path or a Git argument.
  return { repo, base, head, open: open && { path: open.path, lines: open.lines } };
}

export function encodeWalkthrough(link: Walkthrough): string {
  return PREFIX + Buffer.from(JSON.stringify(validate(link))).toString('base64url');
}

export function decodeWalkthrough(text: string): Walkthrough {
  const token = text.trim();
  if (!token.startsWith(PREFIX) || token.length > MAX_TOKEN_LENGTH) {
    throw new Error('Expected a Crosscut walkthrough link beginning with crosscut:v1:.');
  }
  const payload = token.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) throw new Error('Invalid Crosscut walkthrough link.');
  let value: unknown;
  try {
    const bytes = Buffer.from(payload, 'base64url');
    if (bytes.toString('base64url') !== payload) throw new Error();
    value = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Invalid Crosscut walkthrough link.');
  }
  return validate(value);
}

/** Look up the declared fetch URL before machine-specific Git URL rewrites. */
export async function repositoryIdentity(root: string, remote: string): Promise<string | undefined> {
  const urls = await git(root, ['config', '--get-all', `remote.${remote}.url`]).catch(() => '');
  return remoteIdentity(urls.split('\n')[0].trim());
}

async function matchingClone(folder: string, repo: string): Promise<Clone | undefined> {
  const root = (await git(folder, ['rev-parse', '--show-toplevel']).catch(() => '')).trim();
  if (!root) return undefined;
  const commonDir = await repoCommonDir(root);
  if (!commonDir) return undefined;
  const names = (await git(root, ['remote'])).trim().split(/\r?\n/).filter(Boolean);
  const matches = await Promise.all(names.map(async (name) => await repositoryIdentity(root, name) === repo));
  const remotes = names.filter((_, index) => matches[index]);
  return remotes.length ? { root, commonDir, remotes } : undefined;
}

export async function walkthroughClones(folders: string[], repo: string): Promise<Clone[]> {
  const matches = await Promise.all([...new Set(folders)].map((folder) => matchingClone(folder, repo)));
  const clones = new Map<string, Clone>();
  for (const match of matches) {
    if (match && !clones.has(match.commonDir)) clones.set(match.commonDir, match);
  }
  return [...clones.values()];
}

export async function missingWalkthroughCommits(clone: Clone, link: Walkthrough): Promise<string[]> {
  const commits = [...new Set([link.base, link.head])];
  const exists = await Promise.all(commits.map((commit) => hasRef(clone.root, commit)));
  return commits.filter((_, index) => !exists[index]);
}

/** Fetch only pinned objects from a remote already configured in the selected clone. */
export async function fetchWalkthroughCommits(clone: Clone, remote: string, commits: string[]): Promise<void> {
  await git(clone.root, ['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--', remote, ...commits]);
}

export async function walkthroughRequest(clone: Clone, link: Walkthrough): Promise<PresentRequest> {
  const [when, author] = (await git(clone.root, ['show', '-s', '--format=%cr%x1f%an', link.head])).trim().split('\x1f');
  return {
    cmd: 'present',
    commonDir: clone.commonDir,
    worktree: clone.root,
    commit: {
      id: `walkthrough-${link.base}-${link.head}`,
      base: link.base,
      sha: link.head,
      label: `Walkthrough ${link.base.slice(0, 8)}..${link.head.slice(0, 8)}`,
      when,
      author,
    },
    open: link.open,
  };
}
