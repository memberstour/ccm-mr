#!/usr/bin/env bash
# 찬양 MR 스튜디오 배포: main + gh-pages 브랜치를 함께 민다.
set -euo pipefail
cd "$(dirname "$0")/.."

MSG="${1:-update: 찬양 MR 스튜디오}"

git add -A
if ! git diff --cached --quiet; then
  git -c user.email="memberstour@users.noreply.github.com" -c user.name="memberstour" commit -m "$MSG"
fi

git push origin main
git push origin main:gh-pages --force
echo "pushed main + gh-pages"
