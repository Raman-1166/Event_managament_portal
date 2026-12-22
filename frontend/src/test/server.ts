import { setupServer } from 'msw/node';

/** jsdom runs at http://localhost:5173 (vite.config.ts), and the client calls the relative "/api". */
export const API = 'http://localhost:5173/api';

export const server = setupServer();
