import { beforeEach, afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FakeDiscord, FakeGitHub, FORUM_ID, USERNAME } from './fakes';
import { RepositoryWatcher } from '../src/watcher';
import { GitHub } from '../src/github';

let directory: string;
let discord: FakeDiscord;
let fake: FakeGitHub;

beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'agamotto-'));
    discord = new FakeDiscord();
    fake = new FakeGitHub();
});

afterEach(async () => {
    await discord.stop();
    await fake.stop();
    await rm(directory, { recursive: true });
});

function github(options: { username?: string; includePrivate?: boolean } = {}): GitHub {
    return new GitHub({ token: 'token', username: USERNAME, includePrivate: false, baseUrl: fake.baseUrl, ...options });
}

/** A new watcher over the same state, as after a restart. */
function watcher(): RepositoryWatcher {
    return new RepositoryWatcher({
        client: discord.client(),
        github: github(),
        forumId: FORUM_ID,
        statePath: join(directory, 'data', 'state.json')
    });
}

test('the repositories that already existed are left alone', async () => {
    fake.add('old', 1);
    await watcher().check();
    await watcher().check();
    expect(discord.threads).toEqual([]);
    expect(fake.hooks).toEqual([]);
});

test('a new repository gets a thread and a webhook with every event that points to it', async () => {
    fake.add('old', 1);
    await watcher().check();
    fake.add('new', 2);
    await watcher().check();

    expect(discord.threads).toHaveLength(1);
    const [thread] = discord.threads;
    expect(thread?.body).toMatchObject({
        name: 'new',
        message: { embeds: [{ title: 'octocat/new', url: 'https://github.com/octocat/new' }] }
    });
    expect(fake.hooks).toEqual([{
        path: '/repos/octocat/new/hooks',
        body: {
            name: 'web',
            active: true,
            events: ['*'],
            config: {
                url: `https://discord.com/api/webhooks/400000000000000004/webhook-token/github?thread_id=${String(thread?.id)}`,
                content_type: 'json'
            }
        }
    }]);
    expect(discord.messages).toEqual([{
        channelId: String(thread?.id),
        content: expect.stringContaining('Webhook creado') as string
    }]);

    await watcher().check();
    expect(discord.threads).toHaveLength(1);
    expect(fake.hooks).toHaveLength(1);
});

test('the first repository of a user without any counts as new', async () => {
    await watcher().check();
    fake.add('first', 1);
    await watcher().check();
    expect(discord.threads.map(({ body }) => body.name)).toEqual(['first']);
});

test('several repositories go oldest first and share one Discord webhook', async () => {
    await watcher().check();
    for (let index = 0; index < 101; index++) {
        fake.add(`repo-${index}`, index);
    }
    await watcher().check();
    expect(discord.threads.map(({ body }) => body.name)).toEqual(fake.repositories.map(({ name }) => name));
    expect(fake.hooks).toHaveLength(101);
    expect(discord.webhooks).toHaveLength(1);
});

test.each([403, 404])('without permissions (%i) it says so in the thread and does not insist', async (status) => {
    await watcher().check();
    fake.add('foreign', 1);
    fake.hookAnswers.push({ body: 'No', status });
    await watcher().check();
    await watcher().check();
    expect(fake.hooks).toHaveLength(1);
    expect(discord.messages.map(({ content }) => content)).toEqual([expect.stringContaining('No tengo permisos') as string]);
});

test.each([
    ['a server error', { body: 'Oops', status: 502 }],
    ['a rate limit', { body: 'Slow down', status: 403, headers: { 'retry-after': '60' } }]
])('after %s it tries again in the same thread', async (_name, hookAnswer) => {
    await watcher().check();
    fake.add('flaky', 1);
    fake.hookAnswers.push(hookAnswer);
    await watcher().check();
    expect(discord.messages).toEqual([]);

    fake.hookAnswers.push({ body: 'Hook already exists on this repository', status: 422 });
    await watcher().check();
    expect(discord.threads).toHaveLength(1);
    expect(discord.messages).toHaveLength(1);
});

test('private repositories need the token of the watched user', async () => {
    await github({ includePrivate: true }).verify();
    await github({ username: 'someone' }).verify();
    await github({ includePrivate: true }).latestCreation();
    expect(fake.listed).toEqual(['/user/repos']);
    await expect(github({ includePrivate: true, username: 'someone' }).verify()).rejects.toThrow('INCLUDE_PRIVATE');
});
