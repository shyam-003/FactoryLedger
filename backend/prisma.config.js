const loadEnv = require('./src/utils/loadEnv');
const { defineConfig } = require('prisma/config');

loadEnv();

module.exports = defineConfig({
  schema: 'prisma/schema.prisma',
});
