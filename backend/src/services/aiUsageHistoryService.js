const { Op } = require('sequelize');
const { AiAgentLog } = require('../models');
const { getLoggedAiUsage } = require('../utils/aiUsage');

async function getLatestAiUsageByEntity(agentCode, metadataKey, ids) {
  const usageById = new Map();
  if (ids.length === 0) return usageById;

  const logs = await AiAgentLog.findAll({
    where: {
      agent_code: agentCode,
      metadata: { [metadataKey]: { [Op.in]: ids } },
    },
    attributes: ['provider_model', 'tokens_in', 'tokens_out', 'cost_usd', 'metadata'],
    order: [['created_at', 'DESC'], ['id', 'DESC']],
  });

  for (const log of logs) {
    const id = log.metadata[metadataKey];
    if (!usageById.has(id)) usageById.set(id, getLoggedAiUsage(log));
  }
  return usageById;
}

module.exports = { getLatestAiUsageByEntity };
