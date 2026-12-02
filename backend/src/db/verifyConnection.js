const {
  sequelize,
  Role,
  User,
  Product3D,
  Supply,
  WorkshopSetting,
  ExchangeRate,
} = require('../models');

async function verifyConnection() {
  try {
    await sequelize.authenticate();

    const [
      rolesCount,
      usersCount,
      productsCount,
      suppliesCount,
      settingsCount,
      ratesCount,
      usersWithRoles,
    ] = await Promise.all([
      Role.count(),
      User.count(),
      Product3D.count(),
      Supply.count(),
      WorkshopSetting.count(),
      ExchangeRate.count(),
      User.findAll({
        attributes: ['id', 'full_name', 'email', 'is_active'],
        include: [
          {
            model: Role,
            as: 'roles',
            attributes: ['code', 'label'],
            through: { attributes: [] },
          },
        ],
        order: [['email', 'ASC']],
      }),
    ]);

    console.log('Conexión viva a PostgreSQL (Supabase) verificada con Sequelize ORM:');
    console.log(
      JSON.stringify(
        {
          modelsRegistered: Object.keys(sequelize.models).length,
          counts: {
            roles: rolesCount,
            users: usersCount,
            products_3d: productsCount,
            supplies: suppliesCount,
            workshop_settings: settingsCount,
            exchange_rates: ratesCount,
          },
          users: usersWithRoles.map((u) => ({
            email: u.email,
            full_name: u.full_name,
            is_active: u.is_active,
            roles: u.roles.map((r) => r.code),
          })),
        },
        null,
        2
      )
    );
  } finally {
    await sequelize.close();
  }
}

if (require.main === module) {
  verifyConnection().catch((err) => {
    console.error('Fallo verificando conexión a Supabase:', err.message);
    process.exit(1);
  });
}

module.exports = { verifyConnection };
