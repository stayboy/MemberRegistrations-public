# Public AGENTS.md stub

This repository is the **code-only public** mirror of the MemberRegistrations
project. Its working agreement, specs, mockups, process scripts and hooks live
in the private estate repository:

<https://github.com/stayboy/MemberRegistrations-ip> (private - access required)

A clean public clone carries **no hooks**, **no `documents/`**, **no process
gates** and **no pre-commit path**; `npm run verify` is code-only CI. Process
scripts are estate-side, never tracked here.

## Bootstrap (run from the public clone root; estate access required)

Obtain access to the private estate first, then, **from the public repo root**,
clone the estate into the git-ignored `.gates/estate-cache`, overlay it, and
install the hooks:

```bash
git clone https://github.com/stayboy/MemberRegistrations-ip .gates/estate-cache
node .gates/estate-cache/scripts/round/git-preflight.mjs --provision
npm run hooks:install
```

All three paths are relative to the public repo root - running them from
anywhere else provisions the wrong directory. `--provision` overlays the estate
into this worktree and replaces the working-tree `AGENTS.md` with the full
estate agreement. The public stub stays in the index behind skip-worktree
(`git update-index --skip-worktree AGENTS.md`); never stage or commit the full
estate text over it. Re-run `--provision` to refresh the overlay and the
skip-worktree bit after the stub changes upstream.

## Working agreement

Agents working here must read the estate `AGENTS.md`, which the bootstrap
provisions as the working-tree `AGENTS.md` - the rules, grilling and round
process all live there, not in this pointer. The stub itself is protected text
(AGENTS section 10a): every later edit is reviewed and re-recorded before it
lands.

## Round C cutover

Round C recreated this repository as a pristine, code-only snapshot
(`stayboy/MemberRegistrations-public`) from the old `MemberRegistrations`
repository, which is now private and archived as a read-only historical record.
The old repository's name is kept so historical PR and issue links resolve; it
is no longer a push target. `estate-manifest.json` at the public root pins the
exact estate commit and SHA-256 hashes of the covered estate files, and
preflight fails a stale pin (a hash mismatch or a pinned commit that is not an
ancestor of the estate `HEAD`). After cutover the old `main` was frozen and its
existing local branches are ported by content through the estate branch-port
tool, never pushed as-is. Operative remotes point here; any push to the retired
slug is refused by the estate pre-push hook and preflight.
