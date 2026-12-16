const aiAdvisorService = require('../services/aiAdvisorService');
const aiQuoteGuideService = require('../services/aiQuoteGuideService');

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

async function postQuoteGuide(req, res, next) {
  try {
    if (req.body.photos?.length && req.user) {
      await require('../services/legalService').record(req.user.id, 'VISION', 'guide', null);
    }
    const result = await aiQuoteGuideService.runQuoteGuide({
      description: req.body.description,
      photosCount: req.body.photosCount || (req.body.photos ? req.body.photos.length : 0),
      hasModel3d: Boolean(req.body.hasModel3d),
      modelFileName: req.body.modelFileName || null,
      modelFileNames: Array.isArray(req.body.modelFileNames) ? req.body.modelFileNames : [],
      photos: Array.isArray(req.body.photos) ? req.body.photos : [],
      user: req.user || null,
      sessionId: req.ip || null,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { postAdvisor, postQuoteGuide };
