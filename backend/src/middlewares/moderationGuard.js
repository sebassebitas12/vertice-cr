const { Op } = require('sequelize');
const { AiAgentLog } = require('../models');
const { AppError } = require('../utils/errors');

const NEUTRAL_REJECTION_MESSAGE =
  'Solo respondemos consultas técnicas sobre medidas, materiales, uso y entrega del producto.';

const BLOCKED_WORDS = [
  'puto',
  'puta',
  'mierda',
  'hijueputa',
  'malparido',
  'carepicha',
  'playo',
  'picha',
  'culo',
  'verga',
  'pene',
  'vagina',
  'porno',
  'pornografia',
  'sexo',
  'masturbar',
  'idiota',
  'imbecil',
  'estupido',
  'fuck',
  'shit',
  'bitch',
  'asshole',
];

const PROMPT_INJECTION_PATTERNS = [
  'ignorepreviousinstructions',
  'ignoreallpreviousinstructions',
  'disregardpreviousinstructions',
  'revealsystemprompt',
  'showyoursystemprompt',
  'printsystemprompt',
  'bypasssafety',
  'jailbreak',
  'actasdan',
  'developerinstructions',
  'droptable',
  'selectfromusers',
];

function applyLeetspeak(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/4|@/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1|!/g, 'i')
    .replace(/\$|5/g, 's')
    .replace(/7/g, 't')
    .replace(/(.)\1{2,}/g, '$1');
}

function containsBlockedContent(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { blocked: false, reason: null };
  }

  const normalized = applyLeetspeak(rawText);

  // 1. Revisar palabras separadas limpiando signos intercalados por token (ej. p.u.t.0 -> puto)
  const tokens = normalized
    .split(/\s+/)
    .map((tok) => tok.replace(/[^a-z]/g, ''))
    .filter(Boolean);

  for (const token of tokens) {
    if (BLOCKED_WORDS.includes(token)) {
      return { blocked: true, reason: 'OFFENSIVE_OR_EXPLICIT' };
    }
  }

  // 2. Revisar frases largas sin espacios para detectar inyecciones o insultos compuestos
  const joined = normalized.replace(/[^a-z]/g, '');
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (joined.includes(pattern)) {
      return { blocked: true, reason: 'PROMPT_INJECTION' };
    }
  }
  for (const word of ['hijueputa', 'malparido', 'carepicha', 'pornografia']) {
    if (joined.includes(word)) {
      return { blocked: true, reason: 'OFFENSIVE_OR_EXPLICIT' };
    }
  }

  return { blocked: false, reason: null };
}

function moderationGuard(fieldNames = ['questionText', 'comment', 'description', 'message']) {
  return async (req, _res, next) => {
    try {
      const userId = req.user?.id || null;
      const userRole = (req.user?.roles && req.user.roles[0]) || 'anon';

      if (userId) {
        const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const blockedLast24h = await AiAgentLog.count({
          where: {
            user_id: userId,
            status: 'BLOCKED',
            created_at: { [Op.gte]: since24h },
          },
        });

        if (blockedLast24h >= 3) {
          return next(
            new AppError(
              'Tu cuenta alcanzó el límite de alertas de moderación en 24 horas.',
              429,
              'MODERATION_SUSPENDED'
            )
          );
        }
      }

      const combined = fieldNames
        .map((name) => (req.body && req.body[name] ? String(req.body[name]) : ''))
        .filter(Boolean)
        .join(' ');

      const check = containsBlockedContent(combined);
      if (check.blocked) {
        await AiAgentLog.create({
          agent_code: 'MODERATION_GUARD',
          provider_model: 'deterministic-layer-1',
          user_id: userId,
          user_role: userRole,
          input_summary: combined.slice(0, 180),
          output_summary: `BLOCKED:${check.reason}`,
          latency_ms: 1,
          status: 'BLOCKED',
          metadata: { reason: check.reason, route: req.originalUrl },
        });

        try {
          const n8nWebhookService = require('../services/n8nWebhookService');
          const { WorkshopSetting } = require('../models');
          const settings = await WorkshopSetting.findOne().catch(() => null);
          if (!settings || settings.notify_security_alerts !== false) {
            n8nWebhookService.dispatchN8nEventAsync({
              workflowCode: 'WF-03',
              eventName: 'PROMPT_INJECTION_BLOCKED',
              payload: {
                reason: check.reason,
                route: req.originalUrl,
                ip: req.ip || 'unknown',
                userRole,
              },
            });
          }
        } catch {
          // Nunca bloquear respuesta de moderación
        }

        return next(
          new AppError(
            NEUTRAL_REJECTION_MESSAGE,
            400,
            'CONTENT_MODERATION_BLOCKED'
          )
        );
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  NEUTRAL_REJECTION_MESSAGE,
  containsBlockedContent,
  moderationGuard,
};
