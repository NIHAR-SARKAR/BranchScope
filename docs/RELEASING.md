# Releasing BranchScope

Pushing a tag such as `v0.4.0` checks, builds, and publishes the extension.

## Setup (once)

No password or token is stored. The Marketplace is told to trust this repository's release workflow instead
([Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)).

1. **Push the project to GitHub**, including `.github/`, `scripts/`, and `package-lock.json`.
2. **GitHub:** open *Settings → Environments → New environment* and name it `marketplace`.
   Optional, if your GitHub plan offers it: add yourself as a *required reviewer*, and every release waits for your approval.
3. **Marketplace:** open <https://marketplace.visualstudio.com/manage>, choose the publisher `NIHAR-SARKAR`,
   then *Trusted Publishing → Create*, and enter:

   | Field | Value |
   |---|---|
   | Policy name | `BranchScope releases` (any name) |
   | Repository owner | `NIHAR-SARKAR` |
   | Repository name | `BranchScope` |
   | Workflow filename | `release.yml` |
   | Environment | `marketplace` |

   For a **private** repository, make the first release within 48 hours, or the policy expires and has to be created again.

## Each release

1. Set the new version, without creating a tag yet:
   ```bash
   npm version 0.5.0 --no-git-tag-version
   ```
2. Describe the changes in `CHANGELOG.md` under `## 0.5.0`. This text also becomes the GitHub release.
3. Commit, push to `main`, and wait for the *CI* workflow to pass.
4. Create and push the tag:
   ```bash
   git tag v0.5.0
   git push origin v0.5.0
   ```

Follow the progress in the *Actions* tab. The Marketplace can take a few minutes to show the new version.

## What the pipeline does

| Step | Stops the release when |
|---|---|
| Verify the tag | it is not on `main`, or differs from `package.json`, `package-lock.json`, or the changelog |
| Test on Linux, Windows, and macOS | type-checking or a test fails |
| Package | the build fails or the file is damaged |
| Install and start | the package does not install, start, or open the graph in the oldest supported or the newest VS Code |
| Publish to the Marketplace | the version already exists, or the Marketplace refuses it |
| Create the GitHub release | – (attaches the same `.vsix` file) |

*CI* runs the same checks for every push to `main` and every pull request, but without macOS and without publishing.

## When something fails

- **Before publishing:** fix the problem on `main`, then move the tag:
  ```bash
  git tag -d v0.5.0
  git push origin :refs/tags/v0.5.0
  git tag v0.5.0
  git push origin v0.5.0
  ```
- **After publishing:** a version number can only be used once. If only the GitHub release failed, use *Re-run failed jobs*;
  otherwise release a new version such as `0.5.1`.
- **Try the package check locally:**
  ```bash
  npm run package
  node scripts/smoke/run.js branchscope-0.5.0.vsix stable
  ```
