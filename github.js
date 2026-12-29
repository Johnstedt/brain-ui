// Reads and writes single files through GitHub's contents API.

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function encode(text) {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function request(source, path, options = {}) {
  let res;
  try {
    res = await fetch(`${API}/repos/${source.repo}/contents/${path}`, {
      ...options,
      cache: 'no-store', // GitHub lets browsers reuse answers for a minute
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${source.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
  } catch {
    throw new GitHubError(`Can't reach GitHub for ${source.label}. Check your connection.`, 0);
  }
  if (res.ok) return res.json();
  const why = {
    401: `GitHub rejected the key for ${source.label}. It may have expired; add a new one in Settings.`,
    403: `The key for ${source.label} isn't allowed to do that. It needs Contents: Read and write.`,
    404: `Can't find ${path} in ${source.repo}. Check the name, and that the key covers this repo.`,
    409: `${source.label} was changed at the same time. Try again.`,
  }[res.status];
  throw new GitHubError(why ?? `GitHub answered with an error (${res.status}) for ${source.label}.`, res.status);
}

export async function readFile(source, path) {
  const data = await request(source, path);
  return { text: decode(data.content), sha: data.sha };
}

// Applies `change` to the newest version of the file. If someone else saved in
// between, GitHub refuses, and we apply it again on top of their version.
export async function changeFile(source, path, change, message) {
  for (let attempt = 1; ; attempt++) {
    const { text, sha } = await readFile(source, path);
    const next = change(text);
    if (next === text) return text;
    try {
      await request(source, path, {
        method: 'PUT',
        body: JSON.stringify({ message, content: encode(next), sha }),
      });
      return next;
    } catch (e) {
      if (e.status !== 409 || attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
}
