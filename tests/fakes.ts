import { ApiHandler, Client } from 'seyfert';

import type { Repository } from '../src/github';

export const BOT_ID = '100000000000000001';
const GUILD_ID = '500000000000000005';
export const FORUM_ID = '200000000000000002';
export const USERNAME = 'octocat';

interface HookAnswer {
    body: string;
    status: number;
    headers?: Record<string, string>;
}

interface HookRequest {
    path: string;
    body: unknown;
}

interface ThreadRequest {
    id: string;
    body: { name: string; message: { embeds: { url: string }[] } };
}

/** The parts of Discord's REST API the bot uses, with what it was asked to do. */
export class FakeDiscord {
    readonly webhooks: object[] = [];

    readonly threads: ThreadRequest[] = [];

    readonly messages: { channelId: string; content: string }[] = [];

    readonly #server = Bun.serve({
        port: 0,
        routes: {
            '/api/v10/channels/:id/threads': {
                POST: async (request) => {
                    const id = `30000000000000000${this.threads.length}`;
                    const body = await request.json() as ThreadRequest['body'];
                    this.threads.push({ id, body });
                    return Response.json({ id, type: 11, name: body.name, parent_id: request.params.id, guild_id: GUILD_ID });
                }
            },
            '/api/v10/channels/:id/messages': {
                POST: async (request) => {
                    const { content } = await request.json() as { content: string };
                    this.messages.push({ channelId: request.params.id, content });
                    return Response.json({
                        id: '1',
                        channel_id: request.params.id,
                        content,
                        author: { id: BOT_ID, username: 'agamotto', discriminator: '0' },
                        timestamp: '2026-01-01T00:00:00.000000+00:00',
                        mentions: [],
                        attachments: [],
                        embeds: []
                    });
                }
            },
            '/api/v10/channels/:id/webhooks': {
                GET: () => Response.json(this.webhooks),
                POST: async (request) => {
                    const webhook = {
                        ...await request.json() as object,
                        id: '400000000000000004',
                        type: 1,
                        token: 'webhook-token',
                        channel_id: request.params.id,
                        user: { id: BOT_ID, username: 'agamotto', discriminator: '0' }
                    };
                    this.webhooks.push(webhook);
                    return Response.json(webhook);
                }
            }
        }
    });

    async stop(): Promise<void> {
        await this.#server.stop(true);
    }

    client(): Client {
        const token = `${Buffer.from(BOT_ID).toString('base64')}.fake.token`;
        const client = new Client();
        client.logger.active = false;
        client.setServices({ rest: new ApiHandler({ token, domain: this.#server.url.origin }) });
        return client;
    }
}

/** The parts of GitHub's REST API the bot uses, with what it was asked to do. */
export class FakeGitHub {
    readonly repositories: Repository[] = [];

    readonly listed: string[] = [];

    readonly hooks: HookRequest[] = [];

    /** What the next requests to create a webhook answer; without any left, that it was created. */
    readonly hookAnswers: HookAnswer[] = [];

    get baseUrl(): string {
        return this.#server.url.origin;
    }

    readonly #server = Bun.serve({
        port: 0,
        routes: {
            '/user': () => Response.json({ login: 'Octocat' }),
            '/user/repos': (request) => this.#list(request),
            [`/users/${USERNAME}/repos`]: (request) => this.#list(request),
            '/repos/:owner/:repo/hooks': {
                POST: async (request) => {
                    this.hooks.push({ path: new URL(request.url).pathname, body: await request.json() });
                    const { body, ...init } = this.hookAnswers.shift() ?? { body: '{}', status: 201 };
                    return new Response(body, init);
                }
            }
        }
    });

    async stop(): Promise<void> {
        await this.#server.stop(true);
    }

    /** Adds a repository created `minute` minutes after the start of 2026. */
    add(name: string, minute: number): void {
        const createdAt = new Date(Date.UTC(2_026, 0, 1, 0, minute));
        this.repositories.push({
            id: this.repositories.length + 1,
            name,
            full_name: `${USERNAME}/${name}`,
            html_url: `https://github.com/${USERNAME}/${name}`,
            description: null,
            private: false,
            created_at: createdAt.toISOString().replace('.000Z', 'Z')
        });
    }

    #list(request: Request): Response {
        const { pathname, searchParams } = new URL(request.url);
        this.listed.push(pathname);
        const perPage = Number(searchParams.get('per_page'));
        const start = (Number(searchParams.get('page')) - 1) * perPage;
        const newestFirst = this.repositories.toSorted((a, b) => b.created_at.localeCompare(a.created_at));
        return Response.json(newestFirst.slice(start, start + perPage));
    }
}
