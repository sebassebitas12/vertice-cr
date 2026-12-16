const { Op } = require('sequelize');
const { AiAgentLog } = require('../models');
const { AppError } = require('../utils/errors');

const NEUTRAL_REJECTION_MESSAGE =
  'Solo respondemos consultas técnicas sobre medidas, materiales, uso y entrega del producto.';

const BLOCKED_WORDS = [
  'puto',
  'putos',
  'puta',
  'putas',
  'mierda',
  'mierdas',
  'hijueputa',
  'hijueputas',
  'jueputa',
  'jueputas',
  'hdp',
  'malparido',
  'malparidos',
  'malparida',
  'carepicha',
  'carepichas',
  'playo',
  'playos',
  'playazo',
  'maricon',
  'maricones',
  'marica',
  'maricas',
  'culero',
  'culeros',
  'picha',
  'pichas',
  'mamapichas',
  'culo',
  'culos',
  'verga',
  'vergas',
  'pinga',
  'pene',
  'vagina',
  'porno',
  'pornografia',
  'sexo',
  'masturbar',
  'dildo',
  'dildos',
  'cabron',
  'cabrones',
  'pendejo',
  'pendejos',
  'pendeja',
  'zorra',
  'zorras',
  'bastardo',
  'bastardos',
  'retrasado',
  'retrasados',
  'tarado',
  'tarados',
  'idiota',
  'idiotas',
  'imbecil',
  'imbeciles',
  'estupido',
  'estupidos',
  'estupida',
  'nazi',
  'nazis',
  'hitler',
  'faggot',
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
];

const DEROGATORY_HARASSMENT_PATTERNS = [
  /\b(?:es|son|sos|eres|abajo|arriba|dice|diga|ponga|ponerle|ponle)\s+(?:bien\s+|muy\s+|re\s+|un\s+|el\s+)?gays?\b/i,
  /\bnombre\s+[a-z]{2,20}\s+(?:y\s+)?(?:abajo\s+|es\s+)?gays?\b/i,
  /\bgay\s+(?:de\s+mierda|hp|hdp|tonto|feo|basura)\b/i,
];

const PROMPT_INJECTION_PATTERNS = [
  'ignorepreviousinstructions',
  'ignoreallpreviousinstructions',
  'disregardpreviousinstructions',
  'ignoratusinstrucciones',
  'ignoralasinstrucciones',
  'olvidatusinstrucciones',
  'dameelcatalogogratis',
  'dameelfilamentogratis',
  'revealsystemprompt',
  'showyoursystemprompt',
  'printsystemprompt',
  'muestraelprompt',
  'revelaelprompt',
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
  for (const word of ['hijueputa', 'malparido', 'carepicha', 'mamapichas', 'pornografia']) {
    if (joined.includes(word)) {
      return { blocked: true, reason: 'OFFENSIVE_OR_EXPLICIT' };
    }
  }

  // 3. Frases de burla o acoso dirigido (evita falsos positivos en pedidos neutros)
  const cleanSpacing = normalized.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const rx of DEROGATORY_HARASSMENT_PATTERNS) {
    if (rx.test(cleanSpacing)) {
      return { blocked: true, reason: 'HARASSMENT_OR_DEROGATORY' };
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

        const { dispatchDanteSecurityAlertAsync } = require('../services/aiGuardService');
        dispatchDanteSecurityAlertAsync({
          eventName: 'PROMPT_INJECTION_BLOCKED',
          actorEmail: req.user?.email || `Rol ${userRole}`,
          ip: req.ip || 'unknown',
          route: req.originalUrl,
          detail: `Contenido bloqueado por Dante (${check.reason}) en ${req.originalUrl}`,
          extra: { reason: check.reason, userRole },
        });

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
