import { z } from 'zod';

export const aiChatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Please describe your health concern.')
    .max(2000, 'Message cannot exceed 2000 characters.'),
  conversationId: z.string().trim().max(120).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .max(10)
    .default([]),
  language: z.enum(['en', 'bn']).default('en'),
});

export type AiChatRequestInput = z.infer<typeof aiChatRequestSchema>;
