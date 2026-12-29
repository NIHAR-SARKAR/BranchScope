/** Builds the web page address of a commit, or undefined when the remote has none. */
export function buildRemoteCommitUrl(remoteUrl: string, hash: string): string | undefined {
  const base = toWebUrl(remoteUrl.trim());
  if (!base) return undefined;
  const host = new URL(base).hostname;
  if (host.includes('gitlab')) return `${base}/-/commit/${hash}`;
  if (host.includes('bitbucket')) return `${base}/commits/${hash}`;
  return `${base}/commit/${hash}`;
}

/** Builds the address of the form that opens a pull (or merge) request for a branch. */
export function buildPullRequestUrl(remoteUrl: string, branch: string, template = ''): string | undefined {
  const base = toWebUrl(remoteUrl.trim());
  if (!base) return undefined;
  const encoded = encodeURIComponent(branch);
  if (template) return template.replace(/\$\{repoUrl\}/g, () => base).replace(/\$\{branch\}/g, () => encoded);
  const host = new URL(base).hostname;
  if (host.includes('gitlab')) return `${base}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encoded}`;
  if (host.includes('bitbucket')) return `${base}/pull-requests/new?source=${encoded}`;
  return `${base}/compare/${encoded}?expand=1`;
}

/** Web page of a repository, without any credentials the remote may contain. */
export function toWebUrl(remoteUrl: string): string | undefined {
  let origin: string;
  let path: string;

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(remoteUrl)) {
    let url: URL;
    try {
      url = new URL(remoteUrl);
    } catch {
      return undefined;
    }
    if (!url.hostname) return undefined;
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      // `host` leaves out user names and access tokens embedded in the remote.
      origin = `${url.protocol}//${url.host}`;
    } else if (url.protocol === 'ssh:' || url.protocol === 'git:') {
      // The port belongs to ssh/git, not to the web server.
      origin = `https://${url.hostname}`;
    } else {
      return undefined;
    }
    path = url.pathname;
  } else {
    // scp-like syntax: [user@]host:path. A single letter is a Windows drive.
    const match = remoteUrl.match(/^(?:[^@/\\]+@)?([^:/\\@]{2,}):(.+)$/);
    if (!match) return undefined;
    origin = `https://${match[1]}`;
    path = match[2];
  }

  path = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  return path ? `${origin}/${path}` : undefined;
}
