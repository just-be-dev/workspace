// Make Rex the macOS default terminal: what LaunchServices uses to open shell
// scripts and executables (.command/.sh/.tool, double-clicked binaries) and
// ssh:// / x-man-page:// links.
//
// The handler is "Rex Launcher" (rex/launcher, built by rex/launcher/build.sh),
// not Rex.app: Rex.app accepts these files but doesn't run them, so the
// launcher runs each one in a new Rex window through the rex CLI. telnet:// is
// left alone (macOS ships no telnet).
//
// Run with `swift rex/set-default-terminal.swift`. Idempotent: handlers already
// set are skipped. macOS asks the user to confirm each change ("Change default
// app?"), so this waits for that click.
import AppKit
import UniformTypeIdentifiers

let launcherID = "dev.just-be.rex-launcher"
let types = [
  "public.unix-executable",           // executables without an extension
  "com.apple.terminal.shell-script",  // .command, .tool
  "public.shell-script",              // .sh and friends
]
let schemes = ["ssh", "x-man-page"]

let ws = NSWorkspace.shared
guard let launcher = ws.urlForApplication(withBundleIdentifier: launcherID) else {
  print("Rex Launcher (\(launcherID)) is not installed; skipping default terminal")
  exit(0)
}

func bundleID(_ url: URL?) -> String? { url.flatMap { Bundle(url: $0)?.bundleIdentifier } }

// Wait for the completion handler while the user answers the macOS dialog.
func change(_ name: String, current: () -> String?, set: (@escaping (Error?) -> Void) -> Void) -> Bool {
  let before = current()
  if before == launcherID { return true }
  var done = false
  var error: Error?
  set { err in error = err; done = true }
  let deadline = Date().addingTimeInterval(120)
  while !done && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.2)) }
  let reason = error?.localizedDescription ?? (done ? nil : "no confirmation within 120s")
  print("\(name): \(before ?? "none") -> \(reason.map { "unchanged (\($0))" } ?? current() ?? "none")")
  return reason == nil
}

var ok = true
for id in types {
  guard let type = UTType(id) else { continue }
  ok = change(id, current: { bundleID(ws.urlForApplication(toOpen: type)) },
              set: { ws.setDefaultApplication(at: launcher, toOpen: type, completion: $0) }) && ok
}
for scheme in schemes {
  let probe = URL(string: "\(scheme)://x")!
  ok = change(scheme, current: { bundleID(ws.urlForApplication(toOpen: probe)) },
              set: { ws.setDefaultApplication(at: launcher, toOpenURLsWithScheme: scheme, completion: $0) }) && ok
}
exit(ok ? 0 : 1)
