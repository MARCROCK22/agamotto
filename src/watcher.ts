import { type Client, Embed } from 'seyfert';

import type { Repository, GitHub } from './github';

import { State } from './state';

const WEBHOOK_NAME = 'GitHub';

export interface RepositoryWatcherOptions {
    client: Client;
    github: GitHub;
    forumId: string;
    statePath: string;
}

function describe(repository: Repository): Embed {
    return new Embed()
        .setTitle(repository.full_name)
        .setURL(repository.html_url)
        .setDescription(repository.description ?? 'Sin descripción')
        .setFooter({ text: repository.private
            ? 'Privado'
            : 'Público' })
        .setTimestamp(repository.created_at)
        .setColor('Blurple');
}

export class RepositoryWatcher {
    readonly #options: RepositoryWatcherOptions;

    constructor(options: RepositoryWatcherOptions) {
        this.#options = options;
    }

    /** Looks for new repositories once. The first time ever it only records which ones already existed. */
    async check(): Promise<void> {
        const { client, github, statePath } = this.#options;
        const state = await State.load(statePath);
        if (!state) {
            await State.create(statePath, await github.latestCreation());
            return;
        }
        for (const repository of await github.createdAfter(state.since)) {
            if (state.get(repository.id)?.webhook) {
                continue;
            }
            try {
                await this.#announce(repository, state);
            } catch (error) {
                client.logger.error(`No se pudo terminar con ${repository.full_name}, se reintentará`, error);
            }
        }
    }

    async #createThread(repository: Repository, state: State): Promise<string> {
        const { client, forumId } = this.#options;
        const { id: threadId } = await client.threads.create(forumId, {
            name: repository.name,
            message: { embeds: [describe(repository)] }
        });
        await state.set(repository.id, { threadId });
        return threadId;
    }

    /** Saves the state after each step, so a retry continues where the last one failed. */
    async #announce(repository: Repository, state: State): Promise<void> {
        const { client, github } = this.#options;
        const threadId = state.get(repository.id)?.threadId ?? await this.#createThread(repository, state);
        const url = `${await this.#discordWebhook()}/github?thread_id=${threadId}`;
        const webhook = await github.createWebhook(repository.full_name, url);
        await state.set(repository.id, { threadId, webhook });
        client.logger.info(`${repository.full_name}: hilo ${threadId}, webhook ${webhook}`);

        await client.messages.write(threadId, {
            content: webhook === 'created'
                ? 'Webhook creado con todos los eventos: la actividad del repositorio llegará a este hilo.'
                : 'No tengo permisos para crear el webhook en este repositorio.'
        });
    }

    /**
     * The URL of the bot's webhook in the forum. All the repositories share it, each with its own
     * `thread_id`, because Discord allows 15 webhooks per channel.
     */
    async #discordWebhook(): Promise<string> {
        const { client, forumId } = this.#options;
        const webhooks = await client.webhooks.listFromChannel(forumId);
        const webhook = webhooks.find(({ token, user }) => token && user?.id === client.botId)
            ?? await client.webhooks.create(forumId, { name: WEBHOOK_NAME });
        if (!webhook.token) {
            throw new Error('Discord no devolvió el token del webhook');
        }
        return `https://discord.com/api/webhooks/${webhook.id}/${webhook.token}`;
    }
}
