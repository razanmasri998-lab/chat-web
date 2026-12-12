const { config, assertConfig } = require('./config');
const { createPool } = require('./db');
const { createApp } = require('./app');

assertConfig();
const app = createApp({ db: createPool(), config });
app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});
