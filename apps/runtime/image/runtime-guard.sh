# Sourced by every non-interactive bash through BASH_ENV (set in the runtime
# ConfigMap). Not executable on its own.

# Ensure agent shell sub-processes never inherit provider slot paths, raw API
# keys, or short-lived LLM proxy tokens (P1.2 / P1.3).
unset NGERTIIN_PROVIDER_CONNECTION_ID NGERTIIN_PROVIDER_SLOT_HOME NGERTIIN_PROVIDERS_DIR \
  NGERTIIN_LLM_PROXY_TOKEN NGERTIIN_LLM_PROXY_URL ANTHROPIC_AUTH_TOKEN ANTHROPIC_BASE_URL \
  CODEX_HOME CLAUDE_CONFIG_DIR CLAUDE_CODE_OAUTH_TOKEN \
  OPENAI_API_KEY ANTHROPIC_API_KEY \
  OPENAB_ACP_AUTH_KEY OPENAB_ACP_CONTROL_KEY \
  NGERTIIN_ORG_RUNTIME_AUTH_KEY NGERTIIN_RUNTIME_AUTH_KEY

# The conversation token in the spawn-time env expires; OpenAB rewrites the
# current one into OPENAB_CREDENTIALS_DIR on every turn and deletes a revoked
# one, so a missing file must unset the stale value. Nested shells re-read it
# too.
if [ -n "${OPENAB_CREDENTIALS_DIR:-}" ]; then
  for ngertiin_credential in NGERTIIN_TOKEN NGERTIIN_PLAN_API_TOKEN; do
    ngertiin_credential_value=
    if [ -r "$OPENAB_CREDENTIALS_DIR/$ngertiin_credential" ]; then
      IFS= read -r ngertiin_credential_value <"$OPENAB_CREDENTIALS_DIR/$ngertiin_credential" || true
    fi
    if [ -n "$ngertiin_credential_value" ]; then
      export "$ngertiin_credential=$ngertiin_credential_value"
    else
      unset "$ngertiin_credential"
    fi
  done
  unset ngertiin_credential ngertiin_credential_value
fi
