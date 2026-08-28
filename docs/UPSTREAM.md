# Maintain your Ham Radio fork

- Public fork: [kc5cw/gods-eye-view](https://github.com/kc5cw/gods-eye-view)
- Edition/default branch: **ham-radio**
- Original project: [bilawalsidhu/gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view)
- **main** is reserved for unmodified upstream history. Do not put Ham features there.

Start a checkout of the edition:

```bash
git clone --branch ham-radio https://github.com/kc5cw/gods-eye-view.git
cd gods-eye-view
git remote add upstream https://github.com/bilawalsidhu/gods-eye-view.git
git fetch upstream
```

If `upstream` already exists, inspect `git remote -v` rather than adding it again.
Never copy `.env`, certificates, caches, private profiles or deployment backups to Git.

## Review before accepting updates

Work from a clean checkout; commit your work or use a separate worktree first.
Fetching downloads history but does not alter the running edition.

```bash
git fetch upstream
git log --oneline ham-radio..upstream/main
git diff ham-radio...upstream/main --stat
git switch ham-radio
git switch -c integrate-upstream-YYYYMMDD
git merge upstream/main
```

Replace the example branch suffix with a unique date/name. Resolve conflicts by
preserving the Ham extensions while adopting the upstream fix. Do not blindly
choose “ours” or “theirs.” Run the build, tests and browser checks below; push the
integration branch and open a PR whose base is `ham-radio`. Merge it only after
review. A merge commit records which upstream history was integrated.

For **one selected fix**, make a review branch from `ham-radio`, inspect the
upstream commit and its dependencies, then `git cherry-pick <commit-sha>`.
Cherry-picking does not bring in prerequisites automatically and can complicate
a later full merge, so document the original commit in the PR.

To update the fork's clean `main`, with a clean worktree:

```bash
git switch main
git merge --ff-only upstream/main
git push origin main
git switch ham-radio
```

If local `main` is absent, create it from `upstream/main` first. If fast-forward
fails, inspect the divergence; do not force-push or reset away work.

## Release checks

```bash
npm ci
npm test
npm run test:ham
npm run build
npm run check:publication
```

`npm test` includes the upstream browser-independent suite. Node 24 runs its
calibrated allocation probes; Node 26 skips those two probes with a warning.
`test:ham` also includes the new server-side tests. Browser checks should cover
two callsign setups, share-link precedence, pass generation, fresh/old orbital
warnings, clock scrubbing, grey line, Webb, boundaries and optional local voice.

Use `npm version patch --no-git-tag-version` (or minor/major as appropriate) to
update `package.json` and its lockfile, then `npm run docs:version`. The app derives
its label from `package.json`; the docs command updates the static Pages label.
Update the Ham changelog, commit, and tag the reviewed release as `ham-vX.Y.Z`.
Do not tag or publish a release until its changes have passed the checks.

GitHub Pages serves `/docs` from `ham-radio`; a normal push rebuilds the guide.
It publishes documentation only, never your `.env` or the running app server.

References: [GitHub forks](https://docs.github.com/en/pull-requests/how-tos/work-with-forks),
[syncing a fork](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork),
[Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
