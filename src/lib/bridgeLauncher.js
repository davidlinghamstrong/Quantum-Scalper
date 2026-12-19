// Windows launcher for the local MT5 bridge agent. Double-clicking it installs
// the Python packages and starts the agent with the pairing token already set.
export function buildBridgeLauncher({ url, token }) {
  const lines = [
    "@echo off",
    "setlocal",
    "title Quantum Scalper MT5 bridge",
    'cd /d "%~dp0"',
    "",
    'if not exist "bridge_agent.py" (',
    "  echo bridge_agent.py was not found in this folder.",
    "  echo Download bridge_agent.py from the Broker page into this same folder, then double-click this file again.",
    "  pause",
    "  exit /b 1",
    ")",
    "",
    'set "PY="',
    'py -3 --version >nul 2>nul && set "PY=py -3"',
    'if not defined PY python --version >nul 2>nul && set "PY=python"',
    "if not defined PY (",
    "  echo Python 3 is not installed yet.",
    '  echo Install it from https://www.python.org/downloads and tick "Add python.exe to PATH", then double-click this file again.',
    "  pause",
    "  exit /b 1",
    ")",
    "",
    "echo Installing the bridge packages, the first run takes a minute...",
    "%PY% -m pip install --quiet --disable-pip-version-check MetaTrader5 requests",
    "echo Starting the bridge. Keep this window and MetaTrader 5 open.",
    `%PY% bridge_agent.py --url ${url} --token ${token}`,
    "",
    "echo.",
    "echo The bridge stopped.",
    "pause",
  ];
  return lines.join("\r\n") + "\r\n";
}
