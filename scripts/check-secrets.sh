#!/usr/bin/env bash
# PRD 19 v1 验收 10：网页构建产物里不能出现任何推理接口密钥或种子。
# 读取 services/agents/.env（或第 1 个参数指定的文件）里每个非空的密钥和种子，在 apps/web/dist 和 apps/web/functions 中
# 逐个按原文搜索。只打印变量名，从不打印值；值经文件描述符交给 grep，不出现在进程参数里。找到任何一个即以 1 退出。
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
env_file="${1:-$root/services/agents/.env}"
# 密钥和种子的变量名。MS_PROJECT_ID 是公开的项目标识，/u.js 片段可能带着它，不算密钥。
secret_name='(SEED|KEY|TOKEN|SECRET)|^CF_ACCOUNT_ID$'

if [[ ! -f $env_file ]]; then
  echo "找不到 $env_file" >&2
  exit 2
fi
targets=()
for dir in "$root/apps/web/dist" "$root/apps/web/functions"; do
  if [[ -d $dir ]]; then targets+=("$dir"); fi
done
if [[ ${#targets[@]} -eq 0 ]]; then
  echo "找不到 apps/web/dist，先运行 pnpm --filter web build" >&2
  exit 2
fi

checked=0
leaked=0
while IFS= read -r line || [[ -n $line ]]; do
  [[ $line == *=* && ! $line =~ ^[[:space:]]*# ]] || continue
  name="${line%%=*}"
  name="${name//[[:space:]]/}"
  value="${line#*=}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  [[ -n $value && $name =~ $secret_name ]] || continue
  checked=$((checked + 1))
  if grep -rqF -f <(printf '%s\n' "$value") "${targets[@]}"; then
    echo "泄露：$name 的值出现在构建产物里" >&2
    leaked=$((leaked + 1))
  fi
done <"$env_file"

echo "在 ${targets[*]#"$root/"} 中检查了 $checked 个密钥和种子，泄露 $leaked 个"
[[ $leaked -eq 0 ]]
