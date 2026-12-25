const MIN_POLL_SECONDS = 10;

function required(name: string): string {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`Falta la variable de entorno ${name} (mira .env.example)`);
    }
    return value;
}

function pollInterval(): number {
    const seconds = Number(process.env.POLL_INTERVAL_SECONDS?.trim() || 60);
    if (!Number.isFinite(seconds) || seconds < MIN_POLL_SECONDS) {
        throw new Error(`POLL_INTERVAL_SECONDS debe ser un número de ${MIN_POLL_SECONDS} o más`);
    }
    return seconds * 1_000;
}

export const env = {
    discordToken: required('DISCORD_TOKEN'),
    forumChannelId: required('FORUM_CHANNEL_ID'),
    githubUsername: required('GITHUB_USERNAME'),
    includePrivate: process.env.INCLUDE_PRIVATE?.trim() === 'true',
    pollIntervalMs: pollInterval()
};
