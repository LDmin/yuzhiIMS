#!/usr/bin/env bash
# 构建管理端或查询端，并用 .env 里的账号把 dist 覆盖到服务器目录。
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

load_env() {
  local file="$root/.env"
  [ -f "$file" ] || return 0
  local line key value
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    [ -z "$line" ] && continue
    case "$line" in
      \#*) continue ;;
    esac
    case "$line" in
      *=*) ;;
      *) continue ;;
    esac
    key="${line%%=*}"
    value="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    value="${value#\"}"
    value="${value%\"}"
    if [ -z "${!key+x}" ]; then
      printf -v "$key" '%s' "$value"
      export "$key"
    fi
  done < "$file"
}

require() {
  local name="$1"
  if [ -z "${!name:-}" ]; then
    echo "缺少 $name，请写到仓库根目录 .env" >&2
    exit 1
  fi
}

valid_dist() {
  local dest="$1"
  case "$dest" in
    /*/dist) ;;
    *)
      echo "同步路径必须是以 /dist 结尾的绝对路径：$dest" >&2
      exit 1
      ;;
  esac
  case "$dest" in
    *[!A-Za-z0-9/._-]*|*/../*|*/..|../*)
      echo "同步路径含有不安全字符：$dest" >&2
      exit 1
      ;;
  esac
}

load_env
require DEPLOY_HOST
require DEPLOY_USER
require DEPLOY_PASSWORD
DEPLOY_PORT="${DEPLOY_PORT:-22}"

if [ -z "${DEPLOY_ADMIN_DIST:-}" ] && [ -z "${DEPLOY_WEB_DIST:-}" ] && [ -z "${DEPLOY_SUPER_ADMIN_DIST:-}" ]; then
  echo "缺少 DEPLOY_ADMIN_DIST、DEPLOY_SUPER_ADMIN_DIST 或 DEPLOY_WEB_DIST" >&2
  exit 1
fi
[ -n "${DEPLOY_ADMIN_DIST:-}" ] && valid_dist "$DEPLOY_ADMIN_DIST"
[ -n "${DEPLOY_SUPER_ADMIN_DIST:-}" ] && valid_dist "$DEPLOY_SUPER_ADMIN_DIST"
[ -n "${DEPLOY_WEB_DIST:-}" ] && valid_dist "$DEPLOY_WEB_DIST"

askpass=$(mktemp)
chmod 700 "$askpass"
cat > "$askpass" << 'EOF'
#!/bin/sh
printf '%s\n' "$DEPLOY_PASSWORD"
EOF
trap 'rm -f "$askpass"' EXIT
export SSH_ASKPASS="$askpass"
export SSH_ASKPASS_REQUIRE=force
export DISPLAY="${DISPLAY:-:0}"

remote() {
  ssh -p "$DEPLOY_PORT" \
    -o StrictHostKeyChecking=accept-new \
    -o PreferredAuthentications=password \
    -o PubkeyAuthentication=no \
    -o NumberOfPasswordPrompts=1 \
    -o ConnectTimeout=15 \
    "$DEPLOY_USER@$DEPLOY_HOST" "$@"
}

replace_dist() {
  local local_dist="$1"
  local dest="$2"
  local label="$3"
  if [ ! -f "$local_dist/index.html" ]; then
    echo "$label 构建结果里没有 index.html：$local_dist" >&2
    exit 1
  fi
  echo "上传${label}到 $DEPLOY_USER@$DEPLOY_HOST:$dest"
  tar -C "$local_dist" -czf - . | remote "rm -rf -- '$dest' && mkdir -p -- '$dest' && tar -xzf - -C '$dest'"
}

echo "检查服务器登录 $DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PORT"
remote "true"

echo "构建前端"
pnpm --filter @yuzhi/shared build
filters=()
[ -n "${DEPLOY_ADMIN_DIST:-}" ] && filters+=(--filter @yuzhi/admin)
[ -n "${DEPLOY_SUPER_ADMIN_DIST:-}" ] && filters+=(--filter @yuzhi/super-admin)
[ -n "${DEPLOY_WEB_DIST:-}" ] && filters+=(--filter @yuzhi/web)
if [ "${#filters[@]}" -eq 0 ]; then
  echo "没有需要构建的前端应用" >&2
  exit 1
fi
pnpm --parallel "${filters[@]}" build

[ -n "${DEPLOY_ADMIN_DIST:-}" ] && replace_dist "$root/apps/admin/dist" "$DEPLOY_ADMIN_DIST" "管理端"
[ -n "${DEPLOY_SUPER_ADMIN_DIST:-}" ] && replace_dist "$root/apps/super-admin/dist" "$DEPLOY_SUPER_ADMIN_DIST" "平台管理端"
[ -n "${DEPLOY_WEB_DIST:-}" ] && replace_dist "$root/apps/web/dist" "$DEPLOY_WEB_DIST" "查询端"
echo "前端已同步"
