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
  last_processed_sha_by_branch: z.record(z.string(), z.string()).default({}),
  /**
   * Hash of the last integration-relevant diff (tracked + untracked content) that was already
   * sent to Claude, keyed by branch. HEAD often doesn't move between Stop hook runs — a lot of
   * real work happens as uncommitted edits across many turns — so `last_processed_sha_by_branch`
   * alone can't tell "already asked about this exact pending change" apart from "still pending,
   * ask again." This hash is what actually prevents re-invoking Claude on unchanged uncommitted
   * content on every single turn.
   */
  last_relevant_diff_hash_by_branch: z.record(z.string(), z.string()).default({}),
  /** Overrides the built-in "integration-relevant" glob list, if the user wants to customize it. */
  integration_relevant_globs: z.array(z.string()).optional(),
  /** Overrides the built-in "shared file" glob list (proto files, common schemas, shared config). */
  shared_file_globs: z.array(z.string()).optional(),
  /**
   * Hash of the current set of changed shared files that were already auto-pushed to the
   * server, keyed by branch — same "HEAD not moving" problem and same fix as
   * last_relevant_diff_hash_by_branch, just for the shared-files publish step instead of the
   * INTEGRATION.md one.
   */
  last_shared_files_hash_by_branch: z.record(z.string(), z.string()).default({}),

  // --- server linkage (set by `pit connect`) ---------------------------------
  project_slug: z.string().optional(),
  subproject_id: z.string().optional(),
  subproject_slug: z.string().optional(),

  // --- branch tracking --------------------------------------------------------
  /**
   * `auto`: the PIT branch always follows whatever git branch is checked out (the default).
   * `manual`: the user hard-switched with `pit branch <name>` — git branch changes no longer
   * move the PIT branch until they run `pit branch --auto` to re-link.
   */
  branch_mode: z.enum(['auto', 'manual']).default('auto'),
  manual_branch: z.string().optional(),
});

export type PitConfig = z.infer<typeof pitConfigSchema>;
