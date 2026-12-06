#!/usr/bin/env bash
# Safely parses a Docker Compose .env file without executing shell metacharacters
# (such as `<` in `Ngertiin <noreply@ngerti.in>` or `$` in passwords).
load_dotenv_file() {
  local env_file="$1"
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
      '' | \#*) continue ;;
    esac
    case "$line" in
      *=*) ;;
      *) continue ;;
    esac
    key="${line%%=*}"
    val="${line#*=}"
    # Trim optional surrounding single or double quotes (matching Compose .env behavior).
    if [ "${#val}" -ge 2 ]; then
      case "$val" in
        \"*\") val="${val#\"}"; val="${val%\"}" ;;
        \'*\') val="${val#\'}"; val="${val%\'}" ;;
      esac
    fi
    case "$key" in
      [A-Za-z_][A-Za-z0-9_]*)
        export "${key}=${val}"
        ;;
    esac
  done < "$env_file"
}
