# agamotto

Bot de Discord ([Seyfert](https://seyfert.dev)) que vigila los repositorios que crea un usuario de GitHub. Por cada repositorio nuevo:

1. Crea un hilo en un canal foro.
2. Si tu cuenta de GitHub tiene permisos, crea en el repositorio un webhook con todos los eventos que publica en ese hilo. Si no, lo dice en el hilo.

## Uso

Necesita [Bun](https://bun.sh) y el [CLI de GitHub](https://cli.github.com) con la sesión iniciada (`gh auth login`): el bot usa su token.

```sh
bun install
cp .env.example .env   # y rellénalo
bun start
```

| Variable | Qué es |
|---|---|
| `DISCORD_TOKEN` | Token del bot |
| `FORUM_CHANNEL_ID` | ID del canal foro |
| `GITHUB_USERNAME` | Usuario al que se vigila |
| `POLL_INTERVAL_SECONDS` | Cada cuánto se consulta GitHub. Por defecto 60, mínimo 10 |
| `INCLUDE_PRIVATE` | `true` para incluir los repositorios privados. Por defecto `false` |

### Permisos

- **Bot de Discord**, en el foro: ver canal, enviar mensajes, enviar mensajes en hilos, insertar enlaces y gestionar webhooks (`permissions=275414797312` en la URL de invitación). El foro no puede exigir etiquetas.
- **GitHub**: el token de `gh` necesita el scope `repo`, que `gh auth login` pide por defecto. Solo puede crear webhooks en repositorios que administra, así que lo normal es que la cuenta de `gh` sea la del usuario vigilado.

## Cómo funciona

- GitHub no tiene webhooks de usuario, así que el bot consulta la lista de repositorios cada `POLL_INTERVAL_SECONDS`.
- La primera vez solo anota cuáles existían. Lo que ya ha hecho queda en `data/<usuario>.json`: los repositorios creados con el bot apagado se procesan al arrancar, y lo que falla se reintenta en el mismo hilo.
- Un repositorio sin permisos no se reintenta. Para volver a intentarlo, quita su `"webhook"` de ese archivo.
- El webhook de GitHub apunta al [endpoint de Discord compatible con GitHub](https://docs.discord.com/developers/resources/webhook#execute-githubcompatible-webhook). GitHub envía todos los eventos, pero Discord solo muestra los que soporta (push, issues, pull requests, releases, checks, discusiones…).
- Discord permite 15 webhooks por canal, así que todos los repositorios comparten uno y se separan por hilo.

## Desarrollo

```sh
bun test
bun run typecheck
bun run lint       # veslint con @marcrock22/eslintcf
```
