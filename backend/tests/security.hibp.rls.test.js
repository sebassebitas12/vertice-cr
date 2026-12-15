const request = require('supertest');
const app = require('../src/app');
const { sequelize } = require('../src/models');
const { checkPasswordPwned } = require('../src/services/hibpService');

jest.setTimeout(30000);

describe('Seguridad avanzada: HIBP k-anonymity y RLS en Supabase', () => {
  afterAll(async () => {
    await sequelize.close();
  });

  test('HIBP k-anonymity detecta contraseñas filtradas y bloquea registro con 400', async () => {
    const check = await checkPasswordPwned('Superman123!');
    expect(check.skipped).toBe(false);
    expect(check.compromised).toBe(true);
    expect(check.occurrences).toBeGreaterThan(0);

    const agent = request.agent(app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;

    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrf)
      .send({
        fullName: 'Prueba Clave Filtrada',
        email: `hibp.${Date.now()}@verticecr.app`,
        password: 'Superman123!',
        acceptPrivacy: true, policyVersion: require('../src/services/legalService').VERSION,
        acceptTerms: true,
      });

    expect(regRes.status).toBe(400);
    expect(regRes.body.error.code).toBe('COMPROMISED_PASSWORD');
  });

  test('RLS activo en las 31 tablas de negocio y aísla tablas privadas del rol anon', async () => {
    const [tables] = await sequelize.query(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename ASC;
    `);

    const rlsEnabledTables = new Set(
      tables.filter((t) => t.rowsecurity).map((t) => t.tablename)
    );

    const expectedBusinessTables = [
      'users',
      'roles',
      'user_roles',
      'refresh_tokens',
      'password_reset_tokens',
      'products_3d',
      'supplies',
      'inventory_movements',
      'quote_requests',
      'request_attachments',
      'quotes',
      'orders',
      'order_items',
      'payments',
      'supplier_invoices',
      'exchange_rates',
      'campaigns',
      'ai_agent_logs',
      'n8n_webhook_logs',
      'legal_consents',
      'customer_claims',
      'account_deletion_requests',
      'user_addresses',
      'user_passkeys',
      'mfa_backup_codes',
      'team_invitations',
      'workshop_settings',
      'audit_logs',
      'knowledge_chunks',
      'product_reviews',
      'product_questions',
    ];

    for (const tbl of expectedBusinessTables) {
      expect(rlsEnabledTables.has(tbl)).toBe(true);
    }

    // Verificar en transacción con SET LOCAL ROLE anon que las tablas privadas devuelven 0 filas o permiso denegado
    await sequelize.transaction(async (transaction) => {
      await sequelize.query('SET LOCAL ROLE anon;', { transaction });

      const [publicProducts] = await sequelize.query(
        'SELECT count(*)::int AS cnt FROM public.products_3d;',
        { transaction }
      );
      expect(publicProducts[0].cnt).toBeGreaterThanOrEqual(20);

      const [anonUsers] = await sequelize.query(
        'SELECT count(*)::int AS cnt FROM public.users;',
        { transaction }
      );
      expect(anonUsers[0].cnt).toBe(0);

      const [anonOrders] = await sequelize.query(
        'SELECT count(*)::int AS cnt FROM public.orders;',
        { transaction }
      );
      expect(anonOrders[0].cnt).toBe(0);

      const [anonAudit] = await sequelize.query(
        'SELECT count(*)::int AS cnt FROM public.audit_logs;',
        { transaction }
      );
      expect(anonAudit[0].cnt).toBe(0);
    });
  });
});


