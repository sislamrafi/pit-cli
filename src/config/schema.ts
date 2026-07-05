import { z } from 'zod';

export const pitConfigSchema = z.object({
  subproject_name: z.string().min(1),
  server_url: z.string().url().nullable(),
  created_at: z.string().datetime(),
});

export type PitConfig = z.infer<typeof pitConfigSchema>;
