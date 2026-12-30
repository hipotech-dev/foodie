import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { app } = await import('./app.js');
const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`API on http://localhost:${port}`));
