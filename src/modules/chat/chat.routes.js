const express = require('express');
const router = express.Router();
const chatController = require('./chat.controller');
const { chatIntakeSchema } = require('./chat.validation');
const { validate } = require('../../middleware/validate');
const { optionalAuth } = require('../../middleware/auth');

router.post('/intake', optionalAuth, validate(chatIntakeSchema), chatController.handleChatIntake);

const { z } = require('zod');
const { converse } = require('./conversation');
const { sendSuccess } = require('../../utils/apiResponse');
const rateLimit = require('express-rate-limit');
const conversation = chatIntakeSchema.extend({
  language: z.enum(['auto', 'en', 'ta']).default('auto'),
  description: z.string().trim().max(2000).default(''),
  useModel: z.boolean().default(false),
}).refine(body => body.messages.length <= 12 && body.messages.at(-1).role === 'user');

router.get('/capabilities', (req, res) => {
  sendSuccess(res, { statusCode: 200, message: 'Assistant capabilities', data: { gemini: Boolean(process.env.GEMINI_API_KEY) } });
});

router.post('/conversation', rateLimit({ windowMs: 60000, max: 15 }), validate(conversation), async (req, res, next) => {
  try {
    const data = await converse(req.body);
    return sendSuccess(res, { statusCode: 200, message: 'Conversation response', data });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
