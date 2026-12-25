import { $ } from 'bun';

const PAGE_SIZE = 100;
const TIMEOUT_MS = 30_000;

export interface Repository {
    id: number;
    name: string;
    full_name: string;
    html_url: string;
    description: string | null;
    private: boolean;
    /** ISO 8601 in UTC, always with the same format, so two of them compare as strings. */
    created_at: string;
}

/** `forbidden`: the token cannot manage the webhooks of the repository. */
export type WebhookResult = 'forbidden' | 'created';

export interface GitHubOptions {
    token: string;
    username: string;
    includePrivate: boolean;
    baseUrl?: string;
}

/** GitHub also answers 403 when a rate limit is hit, which says nothing about permissions. */
function isRateLimited(response: Response): boolean {
    return response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0';
}

/** The token of the account that is logged in to the GitHub CLI. */
export async function cliToken(): Promise<string> {
    const { exitCode, stderr, stdout } = await $`gh auth token`.nothrow().quiet();
    if (exitCode !== 0) {
        throw new Error(`gh no dio un token, inicia sesión con "gh auth login": ${stderr.toString().trim()}`);
    }
    return stdout.toString().trim();
}

export class GitHub {
    readonly #options: GitHubOptions;

    constructor(options: GitHubOptions) {
        this.#options = options;
    }

    /** Throws when the token is not valid, or when it cannot see the private repositories it is asked for. */
    async verify(): Promise<void> {
        const { login } = await this.#get<{ login: string }>('/user');
        const { includePrivate, username } = this.#options;
        if (includePrivate && login.toLowerCase() !== username.toLowerCase()) {
            throw new Error(`INCLUDE_PRIVATE necesita que la cuenta activa de gh sea ${username}, y es ${login}`);
        }
    }

    /** When the newest repository was created, or the epoch when there are none. */
    async latestCreation(): Promise<string> {
        const [latest] = await this.#page(1);
        return latest?.created_at ?? new Date(0).toISOString();
    }

    /** The repositories created after `date`, oldest first. */
    async createdAfter(date: string): Promise<Repository[]> {
        const created: Repository[] = [];
        for (let page = 1; ; page++) {
            const repositories = await this.#page(page);
            const recent = repositories.filter((repository) => repository.created_at > date);
            created.push(...recent);
            if (recent.length < PAGE_SIZE) {
                return created.toReversed();
            }
        }
    }

    /** Creates a webhook that sends every event to `url`. */
    async createWebhook(fullName: string, url: string): Promise<WebhookResult> {
        const path = `/repos/${fullName}/hooks`;
        const response = await this.#fetch(path, {
            method: 'POST',
            body: JSON.stringify({
                name: 'web',
                active: true,
                events: ['*'],
                config: { url, content_type: 'json' }
            })
        });
        if (response.ok) {
            return 'created';
        }
        const body = await response.text();
        // A previous attempt created it, but the bot stopped before saving it.
        if (response.status === 422 && body.includes('already exists')) {
            return 'created';
        }
        // GitHub hides with a 404 what the token cannot manage.
        if (response.status === 404 || response.status === 403 && !isRateLimited(response)) {
            return 'forbidden';
        }
        throw new Error(`GitHub respondió ${response.status} a POST ${path}: ${body}`);
    }

    #page(page: number): Promise<Repository[]> {
        const { includePrivate, username } = this.#options;
        const query = `sort=created&direction=desc&per_page=${PAGE_SIZE}&page=${page}`;
        return this.#get(includePrivate
            ? `/user/repos?affiliation=owner&${query}`
            : `/users/${encodeURIComponent(username)}/repos?${query}`);
    }

    async #get<T>(path: string): Promise<T> {
        const response = await this.#fetch(path);
        if (!response.ok) {
            throw new Error(`GitHub respondió ${response.status} a GET ${path}: ${await response.text()}`);
        }
        return await response.json() as T;
    }

    #fetch(path: string, init?: RequestInit): Promise<Response> {
        const { baseUrl = 'https://api.github.com', token } = this.#options;
        return fetch(baseUrl + path, {
            ...init,
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Bearer ${token}`,
                'User-Agent': 'agamotto',
                'X-GitHub-Api-Version': '2026-03-10'
            }
        });
    }
}
