const bcrypt = require('bcrypt');
const {
  sequelize,
  Role,
  User,
  Product3D,
  Supply,
  WorkshopSetting,
  AuditLog,
  QuoteRequest,
  Order,
} = require('../src/models');

const EXPECTED_MODELS = [
  'User',
  'Role',
  'UserRole',
  'RefreshToken',
  'PasswordResetToken',
  'UserAddress',
  'UserPasskey',
  'MfaBackupCode',
  'TeamInvitation',
  'Product3D',
  'Supply',
  'InventoryMovement',
  'QuoteRequest',
  'RequestAttachment',
  'Quote',
  'Order',
  'OrderItem',
  'Payment',
  'SupplierInvoice',
  'ExchangeRate',
  'Campaign',
  'AiAgentLog',
  'N8nWebhookLog',
  'CustomerClaim',
  'LegalConsent',
  'AccountDeletionRequest',
  'WorkshopSetting',
  'AuditLog',
  'KnowledgeChunk',
  'ProductReview',
  'ProductQuestion',
];

describe('Base de datos y modelos Sequelize 3FN (Supabase)', () => {
  afterAll(async () => {
    await sequelize.close();
  });

  test('registra los 31 modelos y sus asociaciones principales', () => {
    const registered = Object.keys(sequelize.models);
    expect(registered.length).toBe(31);
    for (const modelName of EXPECTED_MODELS) {
      expect(registered).toContain(modelName);
    }

    expect(User.associations.roles).toBeDefined();
    expect(User.associations.addresses).toBeDefined();
    expect(QuoteRequest.associations.quotes).toBeDefined();
    expect(QuoteRequest.associations.attachments).toBeDefined();
    expect(Order.associations.items).toBeDefined();
    expect(Order.associations.payments).toBeDefined();
    expect(Supply.associations.movements).toBeDefined();
  });

  test('conecta con Supabase y valida conteos base y semilla bcrypt', async () => {
    await sequelize.authenticate();

    const [rolesCount, usersCount, productsCount, suppliesCount, settingsCount] =
      await Promise.all([
        Role.count(),
        User.count(),
        Product3D.count(),
        Supply.count(),
        WorkshopSetting.count(),
      ]);

    expect(rolesCount).toBe(4);
    expect(usersCount).toBeGreaterThanOrEqual(4);
    expect(productsCount).toBeGreaterThanOrEqual(65);
    expect(suppliesCount).toBeGreaterThanOrEqual(45);
    expect(settingsCount).toBe(1);

    const adminUser = await User.findOne({
      where: { email: 'admin@verticecr.app' },
      include: [{ model: Role, as: 'roles' }],
    });

    expect(adminUser).not.toBeNull();
    expect(adminUser.roles.map((r) => r.code)).toContain('admin');
    expect(adminUser.password_hash).toMatch(/^\$2[aby]\$12\$/);

    const demoPassword =
      process.env.SEED_DEMO_PASSWORD || 'VerticeCR#2026!Demo';
    const matches = await bcrypt.compare(demoPassword, adminUser.password_hash);
    expect(matches).toBe(true);
  });

  test('audit_logs es inmutable (OWASP A09): permite INSERT pero rechaza UPDATE y DELETE', async () => {
    const entry = await AuditLog.create({
      event_code: 'TEST_IMMUTABILITY_CHECK',
      entity_type: 'audit_logs',
      entity_id: 'jest-check',
      actor_role: 'system',
      after_data: { verified: true },
    });

    expect(entry.id).toBeDefined();

    await expect(
      entry.update({ event_code: 'TAMPERED' })
    ).rejects.toThrow(/immutable/i);

    await expect(entry.destroy()).rejects.toThrow(/immutable/i);
  });
});
