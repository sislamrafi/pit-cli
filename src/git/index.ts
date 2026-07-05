export {
  isGitRepository,
  getRepoRoot,
  getRemoteUrl,
  getCurrentBranch,
  getCurrentCommitSha,
  getChangedFilesSince,
  GitError,
} from './utils.js';
export type { GitUtilsOptions, ChangedFile, ChangedFileStatus } from './utils.js';
