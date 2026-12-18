console.log('Starting SRK Vibes API...');

const app = require('./app');
const env = require('./config/env');
const connectDB = require('./config/db');
const seed = require('./seed');

const HOST = '0.0.0.0';

async function start() {
  const server = app.listen(env.port, HOST, () => {
    console.log(`SRK Vibes API running on http://${HOST}:${env.port}`);
  });

  server.on('error', (error) => {
    console.error('Failed to bind server:', error.message);
    process.exit(1);
  });

  try {
    await connectDB();
    await seed();
    console.log('Database ready');
  } catch (error) {
    console.error('Database startup failed:', error.message);
  }
}

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
