const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const routes = require('./routes');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: env.corsOrigin.split(',').map((item) => item.trim()), credentials: true }));
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res) => {
  res.json({ message: 'SRK Vibes API is running' });
});

app.get('/health', (req, res) => {
  res.json({ ok: true, message: 'SRK Vibes API is running' });
});

app.use('/api/v1', routes);
app.use(errorHandler);

module.exports = app;
