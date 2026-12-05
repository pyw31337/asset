#!/usr/bin/env bash
# 확장 폴더에 서버 주소·수집 토큰 설정 파일을 만든다(저장소에 올라가지 않는 파일).
set -euo pipefail
F="$HOME/.lets_listings_server"
[ -f "$F" ] || { echo "먼저 setup.sh 를 실행해 주세요."; exit 1; }
URL=$(grep '^URL=' "$F" | cut -d= -f2-); TOKEN=$(grep '^TOKEN=' "$F" | cut -d= -f2-)
umask 077
printf '{ "url": "%s", "token": "%s" }\n' "$URL" "$TOKEN" > "$(dirname "$0")/extension/config.local.json"
echo "확장 설정 파일을 만들었습니다: $(cd "$(dirname "$0")/extension" && pwd)/config.local.json"
