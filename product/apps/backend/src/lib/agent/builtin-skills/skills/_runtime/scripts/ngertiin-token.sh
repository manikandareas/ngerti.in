# Sourced, not executed: the one place builtin skill scripts get their Ngertiin
# token from.
#
#   script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
#   source "$script_dir/../../_runtime/scripts/ngertiin-token.sh"
#   auth_token="$(ngertiin_token)" || exit 1
#
# Lookup order:
#   1. $OPENAB_CREDENTIALS_DIR/NGERTIIN_TOKEN, the conversation token the runtime
#      renews during a turn. When the directory is set it is the only source, so
#      a revoked token is never replaced by the NGERTIIN_TOKEN the process was
#      spawned with.
#   2. NGERTIIN_TOKEN.
#
# It never reads ~/.config/ngertiin/*.yaml: that file holds the account's full
# session token, which scripts must not use.

ngertiin_token() {
  local token=""

  if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
    token=$(cat "$OPENAB_CREDENTIALS_DIR/NGERTIIN_TOKEN" 2>/dev/null || true)
  else
    token="${NGERTIIN_TOKEN:-}"
  fi

  if [[ -z "$token" ]]; then
    echo "Ngertiin authorization is unavailable: run this from a Ngertiin agent conversation, which provides a short-lived NGERTIIN_TOKEN." >&2
    return 1
  fi

  printf '%s\n' "$token"
}
