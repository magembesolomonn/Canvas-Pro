const {execFileSync} = require('node:child_process');

module.exports = function quitMacApp(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Expected a running Mac app');
  execFileSync('/usr/bin/swift', ['-e', `
    import AppKit
    guard let app = NSRunningApplication(processIdentifier: ${pid}) else { exit(0) }
    if !app.terminate() { exit(1) }
  `], {timeout:60000});
};
