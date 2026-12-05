#!/usr/bin/env bash
# 비공개 호가 서버를 내 Cloudflare 계정에 한 번 만든다(D1 데이터베이스 + Worker + 비밀값).
# 사용: bash tools/listing/setup.sh   (맥 터미널 · Node 18+ 필요 · 처음엔 브라우저 로그인 창이 한 번 뜬다)
set -euo pipefail
cd "$(dirname "$0")/worker"
W="npx --yes wrangler@4"

echo "▶ 1/5 Cloudflare 로그인 확인"
if $W whoami 2>&1 | grep -q "not authenticated"; then
  echo "  로그인이 필요합니다. 브라우저 창이 열리면 허용(Allow)을 눌러 주세요."
  $W login
fi
$W whoami 2>&1 | grep -q "not authenticated" && { echo "로그인이 끝나지 않았습니다. 다시 실행해 주세요."; exit 1; }

echo "▶ 2/5 데이터베이스 만들기"
if grep -q 'FILL_ME' wrangler.toml; then
  OUT=$($W d1 create lets-asset-listings 2>&1 || true)
  ID=$(printf '%s' "$OUT" | grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1 || true)
  [ -n "$ID" ] || { echo "데이터베이스 ID를 찾지 못했습니다:"; echo "$OUT"; exit 1; }
  sed -i.bak "s/FILL_ME/$ID/" wrangler.toml && rm -f wrangler.toml.bak
fi
$W d1 execute lets-asset-listings --remote --file=schema.sql

echo "▶ 3/5 서버 올리기"
DEPLOY=$($W deploy 2>&1 | tee /dev/stderr)
URL=$(printf '%s' "$DEPLOY" | grep -Eo 'https://[A-Za-z0-9.-]+\.workers\.dev' | head -1)

echo "▶ 4/5 비밀값 넣기"
INGEST=$(openssl rand -hex 24)
SESSION=$(openssl rand -hex 32)
printf '%s' "$INGEST"  | $W secret put INGEST_TOKEN   >/dev/null
printf '%s' "$SESSION" | $W secret put SESSION_SECRET >/dev/null
read -r -s -p "열람 화면 비밀번호를 정해 주세요(8자 이상): " PW; echo
[ "${#PW}" -ge 8 ] || { echo "8자 이상이어야 합니다."; exit 1; }
printf '%s' "$PW" | $W secret put VIEW_PASSWORD >/dev/null

echo "▶ 5/5 확장 프로그램용 값 저장"
umask 077
printf 'URL=%s\nTOKEN=%s\n' "$URL" "$INGEST" > "$HOME/.lets_listings_server"
echo
echo "완료. 서버 주소: $URL"
echo "확장 프로그램 설정에 넣을 값은 $HOME/.lets_listings_server 에 저장했습니다(저장소에 올리지 마세요)."
