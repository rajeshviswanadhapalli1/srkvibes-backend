console.log('Starting SRK Vibes API...');

const app = require('./app');
const env = require('./config/env');
const connectDB = require('./config/db');
const seed = require('./seed');
const catalog = require('./services/catalog.service');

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
    const repaired = await catalog.ensureUniqueBarcodes();
    if (repaired) console.log(`Repaired ${repaired} duplicate barcodes`);
    console.log('Database ready');
  } catch (error) {
    console.error('Database startup failed:', error.message);
  }
}

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
