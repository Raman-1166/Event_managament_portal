import { createApp } from './app';

// Instantiate at module scope so express-rate-limit initializes outside request dispatch.
const app = createApp();

export default app;
