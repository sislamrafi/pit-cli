import { z } from 'zod';

export const pitConfigSchema = z.object({
  subproject_name: z.string().min(1),
  server_url: z.string().url().nullable(),
  created_at: z.string().datetime(),
  /**
   * Commit SHA that INTEGRATION.md was last regenerated against, keyed by git branch name.
   * Tracked per-branch (like git itself) because the working tree diff between branches is
   * usually unrelated to actual integration-relevant drift — without this, switching branches
   * would produce spurious "changed" diffs or silently skip real ones. A branch with no entry
   * yet has no baseline.
   */
  last_processed_sha_by_branch: z.record(z.string(), z.string()),
  /** Overrides the built-in "integration-relevant" glob list, if the user wants to customize it. */
  integration_relevant_globs: z.array(z.string()).optional(),
});

export type PitConfig = z.infer<typeof pitConfigSchema>;
