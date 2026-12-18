#!/usr/bin/env bash
# Lists the features with a folder in 10_Docs/features: in the working tree, and on every branch.
# Reads only: it never fetches or switches.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

features=10_Docs/features
branch=$(git branch --show-current)
feature=${branch##*/}

echo "branch: ${branch:-(detached HEAD)}"
if [ -n "$branch" ] && [ -f "$features/$feature/functional-requirements.md" ]; then
  echo "match: $features/$feature has functional requirements"
else
  echo "match: none"
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "uncommitted changes:"
  git status --short --untracked-files=all
fi

describe() { # the files of one feature folder, on stdin, as what is ready
  local files
  files=$(cat)
  local state="no requirements"
  grep -q '/functional-requirements\.md$' <<<"$files" && state="requirements"
  grep -q '\.design\.json$' <<<"$files" && state+=", design"
  grep -q '/system-design\.md$' <<<"$files" && state+=", system-design.md"
  grep -q '/ui-design\.md$' <<<"$files" && state+=", ui-design.md"
  grep -q '/verification\.md$' <<<"$files" && state+=", verification.md"
  grep -q '/README\.md$' <<<"$files" && state+=", README.md (built)"
  echo "$state"
}

echo
echo "in the working tree:"
found=
for folder in "$features"/*/; do
  [ -d "$folder" ] || continue
  found=1
  echo "  $(basename "$folder"): $(find "$folder" -type f | describe)"
done
[ -n "$found" ] || echo "  none"

echo
echo "on branches:"
found=
while read -r ref; do
  files=$(git ls-tree -r --name-only "$ref" -- "$features")
  for name in $(sed -nE "s#^$features/([^/]+)/.*#\1#p" <<<"$files" | sort -u); do
    found=1
    echo "  $name: ${ref#refs/*/} ($(grep "^$features/$name/" <<<"$files" | describe))"
  done
done < <(git for-each-ref --format='%(refname) %(symref)' refs/heads refs/remotes | awk 'NF == 1')
[ -n "$found" ] || echo "  none"

echo
echo "worktrees:"
git worktree list | sed 's/^/  /'
