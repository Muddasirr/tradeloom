import http from 'node:http';
import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { attachSocket } from './realtime/socket.js';
import { loadBooks } from './engine/exchange.js';
import { startSimulator } from './market/simulator.js';

await mongoose.connect(config.mongoUri);
await loadBooks();

const server = http.createServer(createApp());
const realtime = attachSocket(server);
const stopSimulator = config.simulate ? await startSimulator({ tickMs: config.simulatorTickMs }) : () => {};

server.listen(config.port, () => console.log(`tradeloom api on :${config.port}`));

async function shutdown() {
  stopSimulator();
  await realtime.close();
  server.close();
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
