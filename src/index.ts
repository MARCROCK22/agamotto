import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'seyfert';

import { RepositoryWatcher } from './watcher';
import { cliToken, GitHub } from './github';
import { env } from './env';

const github = new GitHub({
    token: await cliToken(),
    username: env.githubUsername,
    includePrivate: env.includePrivate
});
await github.verify();

const client = new Client();
await client.start();

const forum = await client.channels.fetch(env.forumChannelId);
if (!forum.isForum()) {
    throw new Error(`FORUM_CHANNEL_ID (${env.forumChannelId}) no es un canal foro`);
}

const watcher = new RepositoryWatcher({
    client,
    github,
    forumId: forum.id,
    // One file per user: changing GITHUB_USERNAME starts from scratch.
    statePath: `data/${env.githubUsername.toLowerCase()}.json`
});

client.logger.info(`Vigilando los repositorios nuevos de ${env.githubUsername} en #${forum.name}`);
while (true) {
    try {
        await watcher.check();
    } catch (error) {
        client.logger.error('Falló la consulta de repositorios, se reintentará', error);
    }
    await sleep(env.pollIntervalMs);
}
