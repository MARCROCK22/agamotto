import { rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { WebhookResult } from './github';

export interface RepositoryState {
    threadId: string;
    /** Missing while the webhook is pending: the next check tries again. */
    webhook?: WebhookResult;
}

interface StateData {
    /** Repositories created up to this date existed before the bot and are left alone. */
    since: string;
    /** By repository id, which survives renames. */
    repositories: Record<string, RepositoryState>;
}

/** What the bot has already done, in a JSON file that is written on every change. */
export class State {
    get since(): string {
        return this.#data.since;
    }

    readonly #path: string;

    readonly #data: StateData;

    private constructor(path: string, data: StateData) {
        this.#path = path;
        this.#data = data;
    }

    static async load(path: string): Promise<undefined | State> {
        const file = Bun.file(path);
        return await file.exists()
            ? new State(path, await file.json() as StateData)
            : undefined;
    }

    static async create(path: string, since: string): Promise<State> {
        const state = new State(path, { since, repositories: {} });
        await state.#save();
        return state;
    }

    async set(repositoryId: number, repository: RepositoryState): Promise<void> {
        this.#data.repositories[repositoryId] = repository;
        await this.#save();
    }

    get(repositoryId: number): RepositoryState | undefined {
        return this.#data.repositories[repositoryId];
    }

    /** Writes to another file first, so stopping halfway never leaves a broken state. */
    async #save(): Promise<void> {
        const temporary = `${this.#path}.tmp`;
        await mkdir(dirname(this.#path), { recursive: true });
        await Bun.write(temporary, JSON.stringify(this.#data, null, 2));
        await rename(temporary, this.#path);
    }
}
