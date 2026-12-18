const app = require('./app');
const env = require('./config/env');
const connectDB = require('./config/db');
const seed = require('./seed');

async function start() {
  await connectDB();
  await seed();
  app.listen(env.port, () => {
    console.log(`SRK Vibes API running on port ${env.port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
