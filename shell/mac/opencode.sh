# opencode machine defaults (macOS)
#
# The shared server URL used to link a scheduled task report to its session.
# This is only a default: an OPENCODE_NTFY_URL in shell/shared/opencode.env
# wins, since shell/shared/opencode.sh sources that file first.
export OPENCODE_NTFY_URL="${OPENCODE_NTFY_URL:-$(_opencode_tailnet_url)}"
