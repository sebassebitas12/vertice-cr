const aiAdvisorService = require('../services/aiAdvisorService');

async function postAdvisor(req, res, next) {
  try {
    const result = await aiAdvisorService.runShopAdvisor({
      message: req.body.message,
      context: req.body.context || {},
      user: req.user || null,
      sessionId: req.ip || null,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { postAdvisor };
