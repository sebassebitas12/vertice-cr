const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  Role,
  TeamInvitation,
  User,
  UserRole,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const mailService = require('./mailService');

async function getWorkshopSettingsAdmin() {
  const [settings, roles, staffUsers, pendingInvites] = await Promise.all([
    WorkshopSetting.findByPk(1),
    Role.findAll(),
    User.findAll({
      include: [
        {
          model: Role,
          as: 'roles',
          where: { code: { [Op.in]: ['admin', 'taller', 'auditor'] } },
          through: { attributes: [] },
        },
      ],
      attributes: ['id', 'full_name', 'email', 'created_at'],
      order: [['created_at', 'ASC']],
    }),
    TeamInvitation.findAll({
      where: {
        accepted_at: null,
        expires_at: { [Op.gt]: new Date() },
      },
      order: [['created_at', 'DESC']],
      limit: 20,
    }),
  ]);

  const roleById = new Map(roles.map((r) => [r.id, r.code]));

  return {
    settings: settings
      ? {
          machineRateCrcHour: Number(settings.machine_rate_crc_hour),
          defaultMarginPct: Number(settings.default_margin_pct),
          defaultWastePct: Number(settings.default_waste_pct),
          quoteValidityDays: Number(settings.quote_validity_days),
          minOrderCrc: Number(settings.min_order_crc),
          polymerRatesCrc: settings.polymer_rates_crc || {},
          sinpePhone: settings.sinpe_phone,
          sinpeHolder: settings.sinpe_holder,
          workshopHours: settings.workshop_hours,
          shippingGamCrc: Number(settings.shipping_gam_crc),
          shippingOutsideGamCrc: Number(settings.shipping_outside_gam_crc),
          aiMonthlyBudgetUsd: Number(settings.ai_monthly_budget_usd),
          aiCommercialPaused: Boolean(settings.ai_commercial_paused),
          notifyWeeklyReport: Boolean(settings.notify_weekly_report),
          notifySecurityAlerts: Boolean(settings.notify_security_alerts),
          notifyLowStock: Boolean(settings.notify_low_stock ?? true),
        }
      : null,
    team: staffUsers.map((u) => ({
      id: u.id,
      fullName: u.full_name,
      email: u.email,
      roles: (u.roles || []).map((r) => r.code),
    })),
    invitations: pendingInvites.map((inv) => ({
      id: inv.id,
      email: inv.email,
      roleCode: roleById.get(inv.role_id) || 'taller',
      expiresAt: inv.expires_at,
    })),
  };
}

async function updateWorkshopSettings(payload, { actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (!settings) {
    throw new AppError('Configuración del taller no encontrada', 404, 'SETTINGS_NOT_FOUND');
  }

  const cleanPhone = payload.sinpePhone
    ? String(payload.sinpePhone).replace(/\D/g, '')
    : settings.sinpe_phone;
  if (cleanPhone.length !== 8) {
    throw new AppError('El teléfono SINPE de Costa Rica debe tener 8 dígitos', 400, 'INVALID_SINPE_PHONE');
  }

  const beforeData = {
    machineRateCrcHour: Number(settings.machine_rate_crc_hour),
    defaultMarginPct: Number(settings.default_margin_pct),
    defaultWastePct: Number(settings.default_waste_pct),
    quoteValidityDays: Number(settings.quote_validity_days),
    minOrderCrc: Number(settings.min_order_crc),
    polymerRatesCrc: settings.polymer_rates_crc,
    sinpePhone: settings.sinpe_phone,
    sinpeHolder: settings.sinpe_holder,
    shippingGamCrc: Number(settings.shipping_gam_crc),
    shippingOutsideGamCrc: Number(settings.shipping_outside_gam_crc),
  };

  const nextFields = {
    machine_rate_crc_hour:
      payload.machineRateCrcHour !== undefined
        ? Number(payload.machineRateCrcHour)
        : settings.machine_rate_crc_hour,
    default_margin_pct:
      payload.defaultMarginPct !== undefined
        ? Number(payload.defaultMarginPct)
        : settings.default_margin_pct,
    default_waste_pct:
      payload.defaultWastePct !== undefined
        ? Number(payload.defaultWastePct)
        : settings.default_waste_pct,
    quote_validity_days:
      payload.quoteValidityDays !== undefined
        ? Number(payload.quoteValidityDays)
        : settings.quote_validity_days,
    min_order_crc:
      payload.minOrderCrc !== undefined ? Number(payload.minOrderCrc) : settings.min_order_crc,
    polymer_rates_crc:
      payload.polymerRatesCrc && typeof payload.polymerRatesCrc === 'object'
        ? { ...(settings.polymer_rates_crc || {}), ...payload.polymerRatesCrc }
        : settings.polymer_rates_crc,
    sinpe_phone: cleanPhone,
    sinpe_holder:
      payload.sinpeHolder !== undefined
        ? String(payload.sinpeHolder).trim()
        : settings.sinpe_holder,
    workshop_hours:
      payload.workshopHours !== undefined
        ? String(payload.workshopHours).trim()
        : settings.workshop_hours,
    shipping_gam_crc:
      payload.shippingGamCrc !== undefined
        ? Number(payload.shippingGamCrc)
        : settings.shipping_gam_crc,
    shipping_outside_gam_crc:
      payload.shippingOutsideGamCrc !== undefined
        ? Number(payload.shippingOutsideGamCrc)
        : settings.shipping_outside_gam_crc,
  };

  await settings.update(nextFields);

  await recordAudit({
    eventCode: 'WORKSHOP_SETTINGS_UPDATED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    beforeData,
    afterData: payload,
  });

  return getWorkshopSettingsAdmin();
}

async function updateNotificationSettings(payload, { actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (!settings) {
    throw new AppError('Configuración no encontrada', 404, 'SETTINGS_NOT_FOUND');
  }
  const updates = {};
  if (payload.notifyWeeklyReport !== undefined) {
    updates.notify_weekly_report = Boolean(payload.notifyWeeklyReport);
  }
  if (payload.notifySecurityAlerts !== undefined) {
    updates.notify_security_alerts = Boolean(payload.notifySecurityAlerts);
  }
  if (payload.notifyLowStock !== undefined && 'notify_low_stock' in settings) {
    updates.notify_low_stock = Boolean(payload.notifyLowStock);
  }
  await settings.update(updates);

  await recordAudit({
    eventCode: 'NOTIFICATION_SETTINGS_UPDATED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    afterData: updates,
  });

  return getWorkshopSettingsAdmin();
}

async function inviteTeamMember({ email, roleCode, actorId, actorRole, ip }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const role = await Role.findOne({ where: { code: roleCode } });
  if (!role || !['taller', 'admin', 'auditor'].includes(role.code)) {
    throw new AppError('Rol de equipo inválido', 400, 'INVALID_ROLE');
  }

  const existingUser = await User.findOne({ where: { email: normalizedEmail } });
  if (existingUser) {
    await UserRole.findOrCreate({
      where: { user_id: existingUser.id, role_id: role.id },
      defaults: { user_id: existingUser.id, role_id: role.id },
    });
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  const invitation = await TeamInvitation.create({
    email: normalizedEmail,
    role_id: role.id,
    token_hash: tokenHash,
    invited_by: actorId || null,
    expires_at: expiresAt,
    accepted_at: existingUser ? new Date() : null,
  });

  await recordAudit({
    eventCode: 'TEAM_MEMBER_INVITED',
    entityType: 'team_invitations',
    entityId: invitation.id,
    actorId,
    actorRole,
    ip,
    afterData: {
      email: normalizedEmail,
      roleCode: role.code,
      assignedImmediately: Boolean(existingUser),
    },
  });

  if (!existingUser && process.env.NODE_ENV !== 'test') {
    mailService
      .sendTeamInvitationEmail({ to: normalizedEmail, roleCode: role.code })
      .catch(() => {
        // La invitación queda guardada en base de datos aunque falle el correo
      });
  }

  return {
    id: invitation.id,
    email: normalizedEmail,
    roleCode: role.code,
    assignedImmediately: Boolean(existingUser),
    expiresAt,
  };
}

async function acceptPendingTeamInvitationsForUser(user, transaction) {
  if (!user || !user.email) return;
  const pending = await TeamInvitation.findAll({
    where: {
      email: String(user.email).trim().toLowerCase(),
      accepted_at: null,
      expires_at: { [Op.gt]: new Date() },
    },
    transaction,
  });
  for (const inv of pending) {
    await UserRole.findOrCreate({
      where: { user_id: user.id, role_id: inv.role_id },
      defaults: { user_id: user.id, role_id: inv.role_id },
      transaction,
    });
    await inv.update({ accepted_at: new Date() }, { transaction });
  }
}

module.exports = {
  getWorkshopSettingsAdmin,
  updateWorkshopSettings,
  updateNotificationSettings,
  inviteTeamMember,
  acceptPendingTeamInvitationsForUser,
};
