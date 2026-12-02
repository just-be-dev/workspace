-- Rex Launcher: the macOS default terminal handler. LaunchServices sends it
-- scripts/executables (open) and ssh:// / x-man-page:// URLs (open location);
-- it passes them to rex-open.sh, which runs them in a new Rex window.

on runHelper(kind, args)
	set helper to POSIX path of (path to resource "rex-open.sh")
	set cmd to "/bin/sh " & quoted form of helper & " " & kind
	repeat with a in args
		set cmd to cmd & " " & quoted form of (a as text)
	end repeat
	do shell script cmd & " >/dev/null 2>&1 &"
end runHelper

on open theItems
	set paths to {}
	repeat with f in theItems
		set end of paths to POSIX path of f
	end repeat
	runHelper("file", paths)
end open

on open location theURL
	runHelper("url", {theURL})
end open location

on run
	do shell script "open -b com.superlogical.rex"
end run
