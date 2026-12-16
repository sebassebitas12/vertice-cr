function getProviderModel(value) {
  const model = String(value || '').trim();
  if (!model || /^(deterministic-|vertice-|domain-classifier-|paused-by-admin$|hacienda-xml-|document-draft-|manual$)/.test(model)) {
    return null;
  }
  return model.replace(/^gemini:/, '') || null;
}

function getLoggedAiUsage(log) {
  if (!log) return null;
  const tokensIn = Number(log.tokens_in || 0);
  const tokensOut = Number(log.tokens_out || 0);
  return {
    model: getProviderModel(log.provider_model),
    tokensIn,
    tokensOut,
    totalTokens: tokensIn + tokensOut,
    costUsd: Number(log.cost_usd || 0),
    usageAvailable: log.metadata?.usageAvailable !== false,
  };
}

function getGeminiTokens(data) {
  const usage = data?.usageMetadata;
  const tokensIn = usage?.promptTokenCount ?? 0;
  const tokensOut = Number.isInteger(usage?.totalTokenCount)
    ? Math.max(0, usage.totalTokenCount - tokensIn)
    : (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
  return {
    tokensIn,
    tokensOut,
    usageAvailable: Number.isInteger(usage?.promptTokenCount) &&
      (Number.isInteger(usage?.totalTokenCount) || Number.isInteger(usage?.candidatesTokenCount)),
  };
}

function getDeepseekTokens(data) {
  const usage = data?.usage;
  return {
    tokensIn: usage?.prompt_tokens ?? 0,
    tokensOut: usage?.completion_tokens ?? 0,
    usageAvailable: Number.isInteger(usage?.prompt_tokens) && Number.isInteger(usage?.completion_tokens),
  };
}

module.exports = { getProviderModel, getLoggedAiUsage, getGeminiTokens, getDeepseekTokens };
