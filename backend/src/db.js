const { Pool } = require('pg');
const { config } = require('./config');

// Real database connection. Tests pass a different object with the same query() method.
function createPool() {
  return new Pool({ connectionString: config.databaseUrl });
}

module.exports = { createPool };
