const { z } = require('zod');

const chatIntakeSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().trim().min(1).max(2000),
    })
  ).min(1).max(40).refine(history => history.some(message => message.role === 'user'), 'Describe the issue first'),
});

module.exports = { chatIntakeSchema };
