#!/bin/sh
# Run what macOS hands the "Rex Launcher" app in a new Rex window, the way
# Terminal.app does: scripts/executables run in their own directory, ssh:// and
# x-man-page:// URLs become `ssh` / `man`. Called by the launcher applet as
#   rex-open.sh file PATH...   or   rex-open.sh url URL...
# Rex.app has no handler of its own that runs a file it's asked to open.
set -u

rex="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"
[ -x "$rex" ] || rex=$(command -v rex) || exit 1

# Bring Rex up first so the new window shows (the CLI starts the server, not the
# app), then run in a block that stays open so output can be read, like
# Terminal's "[Process completed]".
rex_run() {
  cwd=$1
  shift
  open -b com.superlogical.rex
  "$rex" run --keep-open -c "$cwd" -- "$@"
}

urldecode() { printf '%b' "$(printf '%s' "$1" | sed 's/+/ /g; s/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g')"; }

kind=${1:-}
[ $# -gt 0 ] && shift
for arg in "$@"; do
  case $kind in
  file)
    rex_run "$(dirname "$arg")" "$arg"
    ;;
  url)
    rest=${arg#*://}
    rest=${rest%/}
    case $arg in
    ssh://*)
      # ssh://[user@]host[:port]
      hostpart=$(urldecode "$rest")
      port=
      case $hostpart in *:*) port=${hostpart##*:} hostpart=${hostpart%:*} ;; esac
      if [ -n "$port" ]; then
        rex_run "$HOME" ssh -p "$port" "$hostpart"
      else
        rex_run "$HOME" ssh "$hostpart"
      fi
      ;;
    x-man-page://*)
      # x-man-page://[section/]name
      page=$(urldecode "$rest")
      case $page in
      */*) rex_run "$HOME" man "${page%%/*}" "${page#*/}" ;;
      *) rex_run "$HOME" man "$page" ;;
      esac
      ;;
    esac
    ;;
  esac
done
