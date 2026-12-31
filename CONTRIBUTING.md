# Contributing to Angular Helpers

We love contributions! To keep the project maintainable, please follow these guidelines based on the GitHub Flow.

## 🚀 Getting Started

1. **Fork the repository** on GitHub.
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/your-username/angular-helpers.git
   cd angular-helpers
   ```
3. **Install dependencies**:
   ```bash
   pnpm install
   ```
4. **Generate local SSL certificates** (needed for secure browser APIs):
   ```bash
   pnpm nx run web:ssl-generate
   ```

## 🌿 Branching Strategy

- Always create a new branch from `main` for your changes:
  ```bash
  git checkout -b feat/your-feature-name
  # or
  git checkout -b fix/your-bug-name
  ```

## ✍️ Coding Standards

- We use **TypeScript** and **Angular** best practices.
- Standalone components are mandatory.
- Signals are preferred for state management.
- Formatting is managed by `oxfmt` and linting by `oxlint`/`eslint`.

Before opening a pull request, run the CI verification tasks in dependency order (matching `.github/workflows/ci.yml`; see `AGENTS.md` for additional details):

```bash
# Check formatting
pnpm run format:check

# Run linter
pnpm run lint

# Check unused code and dependencies
pnpm exec knip

# Build schematics (required before test:ci) and run unit tests with coverage
pnpm nx build @angular-helpers/schematics
pnpm run test:ci

# Build packages (required before lint:packages) and validate package metadata/exports
pnpm nx run-many -t build:prod
pnpm run lint:packages

# Verify documentation consistency
pnpm exec tsx scripts/verify-docs-consistency.ts

# Build the web app (SSR) and run Chromium browser tests
# First-time setup: pnpm exec playwright install --with-deps chromium
pnpm nx build web --configuration production
pnpm nx e2e web-e2e --configuration ci
```

_Optional (post-merge CI only): Pushes to `main` also run cross-browser smoke tests (`pnpm exec playwright install --with-deps firefox webkit` followed by `pnpm nx e2e web-e2e --configuration cross` after building `web` in production configuration)._

## 📝 Commit Messages

We enforce **Conventional Commits**. Your commit messages must follow this format:

```
<type>(<scope>): <description>
```

Examples:

- `feat(storage): add IndexedDB transport`
- `fix(security): resolve ReDoS vulnerability in password validator`
- `docs(readme): update installation instructions`

_Note: Do not add "Co-Authored-By" or AI attribution to commits._

## 🔀 Pull Requests

1. Push your branch to your fork.
2. Open a **Pull Request** targeting the `main` branch of the original repository.
3. For concurrent `apps/web` UI polish or accessibility waves, follow the [Surface-Area PR Block Batching Protocol](docs/pr-batching-protocol.md) and run `node scripts/group-pr-blocks.mjs` to group small same-surface tasks under the 500–600 LOC cap and avoid same-file merge conflicts. For dependency or lockfile updates, follow the [Lockfile-Freeze Sequencing Policy](docs/pr-batching-protocol.md#lockfile-freeze-sequencing-policy) so only one active PR edits `pnpm-workspace.yaml` and/or `pnpm-lock.yaml` at a time.
4. Ensure all CI checks (linting, formatting, unit tests, and browser smoke tests) pass.
5. Maintainers will review your PR and merge it once approved.
