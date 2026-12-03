# Git & Deployment Rules

## Protected Branches (`main`, `master`, production branches)
- **STRICT PROHIBITION**: NEVER push directly to `main`, `master`, or production branches under any circumstances without explicit, unambiguous user confirmation and permission.
- **NEVER merge pull requests into `main`** without explicit user instruction.

## Isolated Branches & Git Worktrees (Mandatory for Every Task)
- Because multiple tasks may run concurrently, **always** create a dedicated feature/fix branch and an isolated git worktree before making any code edits so tasks never collide on the shared default checkout.
  - Example: `git worktree add -b <type>/<short-slug> ../.worktrees/<repo>-<short-slug> origin/main`
- Perform all edits, builds, and tests inside the task's worktree, keeping the default `main` checkout clean.

## Pull Requests for Review
- **Always** push the task branch and open a Pull Request with a clear, structured description (summary of changes, key files, and verification/test results) at the end of every coding task so the user can review it.

## Merged Worktree Cleanup
- Once a PR is merged and no active work is being done in its worktree (clean working tree), discard/remove the worktree (`git worktree remove <path>`), delete the local merged branch (`git branch -d <branch>`), and prune stale metadata (`git worktree prune`) so leftover worktrees do not accumulate.
