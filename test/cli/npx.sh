#!/usr/bin/env bash
# End to end through npm, as a user runs it: install, update, not-a-repo and serve from a packed .tgz with
# `npm exec --yes --package=<tgz> -- eleven ...`, plus a byte diff against install.sh.
#   bash test/cli/npx.sh <path/to/eleven-kit-x.y.z.tgz> <scratch folder>
set -euo pipefail
kit="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tgz="$1"; work="$2"
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
fail() { echo "FAIL: $*" >&2; exit 1; }
pkg="$(native "$(cd "$(dirname "$tgz")" && pwd)/$(basename "$tgz")")"
eleven() { npm exec --yes --package="$pkg" -- eleven "$@"; }
new_project() { local d="$work/$1"; rm -rf "$d"; mkdir -p "$d"; git -C "$d" init -q; (cd "$d" && pwd); }
only_commands() {   # the only files under .claude/ are the three commands (security review M3)
  local got; got="$(cd "$1/.claude" && find . -type f -o -type l | sort | tr '\n' ' ')"
  [ "$got" = "./commands/eleven-continue.md ./commands/eleven-new.md ./commands/eleven-preview.md ./commands/eleven-status.md " ] || fail ".claude holds: $got"
}

echo "== install (no path: the current folder)"
p="$(new_project npx)"
out="$(cd "$p" && eleven install 2>&1)" || fail "install exit $?: $out"
echo "$out"
for f in AGENTS.md README.md install.sh install.ps1 VERSION project.md agents/cto.md templates/playbooks/bugfix.md \
         docs/roadmap.md ui/index.html ui/serve.mjs commands/eleven-status.md work decisions; do
  [ -e "$p/eleven/$f" ] || fail "missing eleven/$f"
done
[ ! -e "$p/eleven/ui/test" ] || fail "eleven/ui/test was installed"
grep -qxF "/eleven/" "$p/.git/info/exclude" || fail "eleven/ is not excluded"
grep -qxF "/.claude/commands/eleven-*.md" "$p/.git/info/exclude" || fail "the commands are not excluded"
[ -z "$(git -C "$p" status --porcelain --untracked-files=all)" ] || fail "git status is not clean"
only_commands "$p"
grep -q "npx eleven-kit@latest serve" <<<"$out" || fail "no serve hint"

echo "== same eleven/ as install.sh"
q="$(new_project sh)"
bash "$kit/install.sh" "$q" >/dev/null
diff -r "$q/eleven" "$p/eleven" || fail "install.sh and npx installs differ"

echo "== update over an edited install"
echo "OLD" > "$p/eleven/AGENTS.md"
echo "MY PROJECT" > "$p/eleven/project.md"
echo "0.0.1" > "$p/eleven/VERSION"
out="$(eleven update "$p" 2>&1)" || fail "update exit $?: $out"
echo "$out"
cmp -s "$kit/AGENTS.md" "$p/eleven/AGENTS.md" || fail "update did not refresh AGENTS.md"
[ "$(cat "$p/eleven/project.md")" = "MY PROJECT" ] || fail "update touched project.md"
grep -q "0.0.1 → " <<<"$out" || fail "update did not report the version change"
[ -z "$(git -C "$p" status --porcelain --untracked-files=all)" ] || fail "git status is not clean after update"
only_commands "$p"

echo "== not a git repo"
r="$work/plain"; rm -rf "$r"; mkdir -p "$r"
out="$(eleven install "$r" 2>&1)" || fail "not-a-repo install exit $?: $out"
grep -qxF "Not a git repo; add /eleven/ to your ignore file yourself if you need to." <<<"$out" || fail "no not-a-repo message"
[ -f "$r/eleven/AGENTS.md" ] || fail "not installed"

echo "== serve on the default port (SERVE_PORT=n to use another), then stop it"
node "$kit/test/cli/serve-check.mjs" "$p" -- npm exec --yes --package="$pkg" -- eleven serve ${SERVE_PORT:+--port "$SERVE_PORT"}

echo "npx checks passed"
