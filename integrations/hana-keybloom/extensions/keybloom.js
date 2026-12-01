// Keybloom 桌宠联动 for HanaAgent
//
// Listens to the agent's own pipeline events and forwards them to Keybloom's local
// companion server, in the same shape Claude Code's hooks use, so Keybloom shows the
// matching animation (thinking / reading / typing / tail presses Enter for commands /
// error / done).
//
// Only ever talks to 127.0.0.1. If Keybloom isn't running (or its "AI 与 MCP 扩展" switch
// is off) the requests simply fail quietly and HanaAgent is not affected.
//
// Port: Keybloom's default is 27420. If you changed it in Keybloom, set the environment
// variable KEYBLOOM_PORT, or edit DEFAULT_PORT below.

import http from 'node:http';

const DEFAULT_PORT = 27420;
const SOURCE = 'Hana';
const TIMEOUT_MS = 800;

function port() {
  const fromEnv = Number(process.env.KEYBLOOM_PORT);
  return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_PORT;
}

/** Fire-and-forget POST to Keybloom; never throws, never blocks the agent. */
function notify(body) {
  try {
    const data = JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: port(),
        path: `/hook?source=${SOURCE}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
        timeout: TIMEOUT_MS,
      },
      (res) => res.resume(),
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => {});
    req.end(data);
  } catch {
    // ignore: the companion is optional
  }
}

export default function keybloomCompanion(pi) {
  // User sent a message, agent starts working -> thinking
  pi.on('agent_start', () => {
    notify({ hook_event_name: 'UserPromptSubmit' });
  });

  // Each tool call -> Keybloom picks the animation from the tool name
  // (bash -> runs a command, edit/write -> types, read/grep/find/ls -> reads, web -> looks things up)
  pi.on('tool_call', (event) => {
    notify({ hook_event_name: 'PreToolUse', tool_name: String(event?.toolName ?? '') });
    return undefined; // never modify or block the call
  });

  // Tool failed -> error reaction
  pi.on('tool_result', (event) => {
    if (event?.isError) {
      notify({ hook_event_name: 'PostToolUseFailure', tool_name: String(event?.toolName ?? '') });
    }
    return undefined; // never modify the result
  });

  // Agent finished replying -> done
  pi.on('agent_end', () => {
    notify({ hook_event_name: 'Stop' });
  });
}
