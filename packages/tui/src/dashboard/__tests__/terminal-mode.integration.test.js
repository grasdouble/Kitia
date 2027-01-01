import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import test from 'node:test';

import { fakeClients } from '../../__tests__/fake-clients.js';

// Runs a dashboard on a real terminal, which only Python opens without another dependency. It ends the dashboard with a
// signal, then tells how that left the terminal: whether what is typed is shown, edited by line, and can interrupt.
const driver = String.raw`
import fcntl, json, os, pty, select, signal, struct, subprocess, sys, termios, time
node, script, name, leaving = sys.argv[1:]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 50, 160, 0, 0))
flags = {'echo': termios.ECHO, 'lines': termios.ICANON, 'interrupts': termios.ISIG}
def modes():
    local = termios.tcgetattr(slave)[3]
    return {key: bool(local & flag) for key, flag in flags.items()}
before = modes()
child = subprocess.Popen([node, script], stdin=slave, stdout=slave, stderr=slave)
output = b''
# Goes on reading, as a terminal does: its modes only change once what was written before is read.
def wait_until(done, what):
    global output
    limit = time.monotonic() + 60
    while not done():
        if time.monotonic() > limit:
            child.kill()
            raise SystemExit('%s: %r' % (what, output[-3000:]))
        if select.select([master], [], [], 0.005)[0]:
            output += os.read(master, 65536)
def wait_for(mark):
    wait_until(lambda: mark in output, 'missing %r' % mark)
wait_for('›  local-01'.encode())
during = modes()
if leaving == 'leaving':
    # The dashboard asks where the cursor is, and is left without an answer: it waits for a moment.
    os.write(master, b'\x1b[3~')
    wait_for(b'\x1b[6n')
    os.write(master, b'\x1b[27u')
    os.write(master, b'q')
    wait_for(b'\x1b[?1049l')
    left = time.monotonic()
    wait_until(lambda: not any(modes().values()) or time.monotonic() > left + 0.9, 'modes')
    during = modes()
child.send_signal(getattr(signal, name))
wait_until(lambda: child.poll() is not None, 'still running')
print(json.dumps({'before': before, 'during': during, 'after': modes(), 'code': child.wait()}))
`;

const host = (root, launch, clients) => `
import { homedir } from 'node:os';
if (homedir() !== ${JSON.stringify(root)}) throw new Error('This is not the home of the test: ' + homedir());
const { runDashboard } = await import(${JSON.stringify(launch)});
process.exitCode = await runDashboard({
  project: ${JSON.stringify(join(root, 'project'))},
  user: ${JSON.stringify(root)},
  env: ${JSON.stringify({ ...clients, KITIA_CONFIG_DIR: join(root, 'config') })},
  version: '1.0.0',
  fetch: async () => ({ ok: true, json: async () => ({ version: '1.0.0' }) }),
});
`;

async function endWith(t, signal, leaving = 'open') {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-terminal-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10 }));
  const skill = join(root, '.agents', 'skills', 'local-01');
  for (const directory of [join(root, 'project'), join(root, 'config'), skill])
    await mkdir(directory, { recursive: true });
  await writeFile(join(root, 'config', 'onboarding-complete'), '1\n');
  await writeFile(join(skill, 'SKILL.md'), '---\nname: local-01\ndescription: Local.\n---\n');
  const script = join(root, 'dashboard.mjs');
  await writeFile(script, host(root, new URL('../launch.js', import.meta.url).href, await fakeClients(t, {})));
  const { CI: _ci, ...environment } = process.env;
  const env = { ...environment, HOME: root, USERPROFILE: root };
  const python = spawn('python3', ['-c', driver, process.execPath, script, signal, leaving], { env });
  const failed = new Promise((_resolve, reject) => python.once('error', reject));
  const [output, errors] = await Promise.race([Promise.all([text(python.stdout), text(python.stderr)]), failed]);
  assert.equal(errors, '');
  return JSON.parse(output);
}

const usual = { echo: true, lines: true, interrupts: true };
const raw = { echo: false, lines: false, interrupts: false };
const options = { skip: process.platform === 'win32' && 'Windows has no such terminal modes', timeout: 180_000 };
const numbers = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

for (const [signal, number] of Object.entries(numbers)) {
  test(`${signal} gives the terminal back as it was`, options, async (t) => {
    const { before, during, after, code } = await endWith(t, signal);
    assert.deepEqual([before, during, after], [usual, raw, usual]);
    assert.equal(code, -number);
  });

  test(`${signal} while the last report is waited for gives the terminal back too`, options, async (t) => {
    const { during, after, code } = await endWith(t, signal, 'leaving');
    assert.deepEqual([during, after], [raw, usual]);
    assert.equal(code, -number);
  });
}
