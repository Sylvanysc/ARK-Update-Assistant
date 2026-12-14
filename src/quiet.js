'use strict';
// Node can cache core debug flags before any JS module runs.
module.exports = { unsafeTrace: !!(process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE) };
// Before loading the login libraries. Never alter Windows-wide settings.
for (const key of ['DEBUG', 'DEBUG_FD', 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'SSLKEYLOGFILE'])
  delete process.env[key];
