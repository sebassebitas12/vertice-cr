const env = require('./config/env');
const { sequelize } = require('./models');
const app = require('./app');

async function startServer() {
  try {
    await sequelize.authenticate();
    require('./services/privacyCleanup').startCleanup();
    app.listen(env.port, () => {
      console.log(`Vértice CR API escuchando en http://localhost:${env.port}`);
    });
  } catch (err) {
    console.error('No se pudo iniciar el servidor:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
