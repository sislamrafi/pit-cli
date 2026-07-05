export {
  isGitRepository,
  getRepoRoot,
  getRemoteUrl,
  getCurrentCommitSha,
  getChangedFilesSince,
  GitError,
} from './utils.js';
export type { GitUtilsOptions, ChangedFile, ChangedFileStatus } from './utils.js';
