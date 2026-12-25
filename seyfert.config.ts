import { config } from 'seyfert';

import { env } from './src/env';

export default config.bot({
    token: env.discordToken,
    intents: ['Guilds'],
    locations: {
        base: 'src'
    }
});
