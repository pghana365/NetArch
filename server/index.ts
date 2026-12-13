import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 4000);
// Single-user tool: bind to localhost by default. Put it behind an authenticating reverse proxy before exposing it.
const host = process.env.HOST ?? '127.0.0.1';
createApp().listen(port, host, () => console.log(`NetArch API listening on http://${host}:${port}`));
