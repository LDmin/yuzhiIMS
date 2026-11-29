#!/usr/bin/env bash
# 在服务器上用 git 拉取 GitHub 的 main，再安装依赖、构建 API、执行迁移，并重启 pm2。
# GitHub 的 HTTPS 在服务器上会中断，拉取走 SSH 443。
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

valid_token() {
  local label="$1"
  local value="$2"
  case "$value" in
    /*) ;;
    *)
      echo "$label 必须是绝对路径：$value" >&2
      exit 1
      ;;
  esac
  case "$value" in
    *[!A-Za-z0-9/._-]*|*/../*|*/..|../*)
      echo "$label 含有不安全字符：$value" >&2
      exit 1
      ;;
  esac
}

load_env
require DEPLOY_HOST
require DEPLOY_USER
require DEPLOY_PASSWORD
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_API_DIR="${DEPLOY_API_DIR:-/min_projects/yuzhiIMS}"
DEPLOY_API_APP="${DEPLOY_API_APP:-yuzhi-api}"
DEPLOY_NODE_BIN="${DEPLOY_NODE_BIN:-/root/.nvm/versions/node/v22.23.5/bin}"
valid_token "DEPLOY_API_DIR" "$DEPLOY_API_DIR"
valid_token "DEPLOY_NODE_BIN" "$DEPLOY_NODE_BIN"
case "$DEPLOY_API_APP" in
  *[!A-Za-z0-9._-]*)
    echo "DEPLOY_API_APP 含有不安全字符：$DEPLOY_API_APP" >&2
    exit 1
    ;;
esac

if git status -sb | head -n 1 | grep -q '\[ahead'; then
  echo "本机还有未推送的提交。这次只会把 GitHub 上的 origin/main 部署到服务器。" >&2
fi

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

echo "部署后端到 $DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_API_DIR"
ssh -p "$DEPLOY_PORT" \
  -o StrictHostKeyChecking=accept-new \
  -o PreferredAuthentications=password \
  -o PubkeyAuthentication=no \
  -o NumberOfPasswordPrompts=1 \
  -o ConnectTimeout=15 \
  "$DEPLOY_USER@$DEPLOY_HOST" "bash -lc 'bash -s'" <<EOF
set -euo pipefail
export PATH="${DEPLOY_NODE_BIN}:\$PATH"
hash -r
if [ ! -x "${DEPLOY_NODE_BIN}/node" ]; then
  echo "找不到 Node：${DEPLOY_NODE_BIN}/node" >&2
  exit 1
fi
for cmd in node pnpm pm2 git curl; do
  if ! command -v "\$cmd" >/dev/null 2>&1; then
    echo "服务器上找不到 \$cmd" >&2
    exit 1
  fi
done
echo "使用 Node \$(node -v)"
cd "${DEPLOY_API_DIR}"
origin_url=\$(git remote get-url origin)
case "\$origin_url" in
  https://github.com/*)
    repo_path=\${origin_url#https://github.com/}
    repo_path=\${repo_path%.git}
    git remote set-url origin "git@github.com:\${repo_path}.git"
    ;;
  git@github.com:*) ;;
  *)
    echo "origin 不是 GitHub 仓库：\$origin_url" >&2
    exit 1
    ;;
esac
export GIT_SSH_COMMAND="ssh -i /root/.ssh/id_ed25519_1panel -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -p 443 -o HostName=ssh.github.com"
fetched=0
for attempt in 1 2 3; do
  if git fetch origin; then
    fetched=1
    break
  fi
  echo "git fetch 失败，第 \${attempt} 次" >&2
  sleep 2
done
if [ "\$fetched" != 1 ]; then
  echo "git fetch 失败" >&2
  exit 1
fi
git checkout -f -B main origin/main
git branch -u origin/main
echo "已对齐 \$(git rev-parse --short HEAD) \$(git log -1 --format=%s)"
pnpm install
pnpm build:packages
pnpm --filter @yuzhi/api exec prisma generate
pnpm --filter @yuzhi/api exec prisma migrate deploy
pnpm --filter @yuzhi/api build
pm2 restart "${DEPLOY_API_APP}"
port=3000
if [ -f .env ]; then
  parsed=\$(sed -n 's/^PORT=//p' .env | head -1 | tr -d '"[:space:]')
  case "\$parsed" in
    ''|*[!0-9]*) ;;
    *) port=\$parsed ;;
  esac
fi
ok=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  if curl -fsS "http://127.0.0.1:\${port}/api/health" >/dev/null; then
    ok=1
    break
  fi
  sleep 1
done
if [ "\$ok" != 1 ]; then
  echo "API 没有在端口 \${port} 起来" >&2
  pm2 logs "${DEPLOY_API_APP}" --lines 50 --nostream >&2 || true
  exit 1
fi
echo "后端已更新，健康检查通过"
EOF
