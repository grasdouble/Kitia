import errno
import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time


FRAME_HEADER = re.compile(r'(?: */\\_/\\ +██[^\r\n]*|^Kitia \S+)\r?$', re.MULTILINE)


def screen_until(master, pattern, without=None, table_row=None):
    deadline = time.monotonic() + 8
    raw = b''
    text = ''
    screen = None
    while time.monotonic() < deadline:
        remaining = max(0, deadline - time.monotonic())
        # A visible frame precedes Ink's passive input subscriptions. Let the
        # repaint settle before acting on it, without resending consent keys.
        ready, _, _ = select.select([master], [], [], min(0.08, remaining) if screen else remaining)
        if not ready:
            if screen:
                return screen
            break
        try:
            raw += os.read(master, 65536)
        except OSError as error:
            if error.errno != errno.EIO:
                raise
            break
        text = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', raw).decode(errors='replace')
        if isinstance(pattern, list) or without is not None or table_row is not None:
            headers = list(FRAME_HEADER.finditer(text))
            frame = text[headers[-1].start():] if headers else text
            required = pattern if isinstance(pattern, list) else [pattern]
            visible = all(item in frame for item in required) and (without is None or without not in frame)
            screen = text if visible and (table_row is None or table_row.search(frame)) else None
        elif pattern in text:
            screen = text
    headers = list(FRAME_HEADER.finditer(text))
    frame = text[headers[-1].start():] if headers else text
    raise AssertionError(f'Expected terminal text {pattern!r}; latest frame:\n{frame[-9500:]}')


def page_until(master, screen, required):
    # Pages through the details, as a user would, until the text is on screen.
    for _ in range(12):
        raw = b''
        while select.select([master], [], [], 0.3)[0]:
            raw += os.read(master, 65536)
        screen += re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', raw).decode(errors='replace')
        if all(item in latest_frame(screen) for item in required):
            return screen
        os.write(master, b'\x1b[6~')
    raise AssertionError(f'No details page shows {required!r}:\n{latest_frame(screen)[-9500:]}')


def wait_for_exit(master, pid):
    deadline = time.monotonic() + 6
    tail = b''
    while time.monotonic() < deadline:
        ready, _, _ = select.select([master], [], [], max(0, deadline - time.monotonic()))
        if not ready:
            break
        try:
            chunk = os.read(master, 65536)
        except OSError as error:
            if error.errno != errno.EIO:
                raise
            break
        if not chunk:
            break
        tail = (tail + chunk)[-2000:]
    def timed_out(_signal, _frame):
        raise AssertionError(f'Dashboard did not exit after Quit; final output: {tail!r}')

    remaining = deadline - time.monotonic()
    if remaining <= 0:
        timed_out(None, None)
    signal.signal(signal.SIGALRM, timed_out)
    signal.setitimer(signal.ITIMER_REAL, remaining)
    try:
        _, status = os.waitpid(pid, 0)
        assert os.waitstatus_to_exitcode(status) == 0, status
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


def latest_frame(screen):
    headers = list(FRAME_HEADER.finditer(screen))
    assert headers, screen
    return screen[headers[-1].start():]


def click(master, screen, target):
    for row, line in enumerate(latest_frame(screen).split('\n'), 1):
        match = target.search(line)
        if not match:
            continue
        column = match.start(target.groups)
        # SGR input can arrive in more than one read.
        os.write(master, b'\x1b[<')
        os.write(master, f'0;{column + 1};{row}m'.encode())
        return
    raise AssertionError(f'No visible mouse target {target.pattern!r}: {screen!r}')


# The default size is the smallest the dashboard accepts.
def drive(executable, actions, cwd, rows=50, columns=140):
    pid, master = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        os.execv(executable, [executable, 'dashboard'])
    try:
        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
        screen = ''
        for action in actions:
            if 'current' in action and all(item in latest_frame(screen) for item in action['wait']):
                os.write(master, action['then'].encode())
                continue
            if 'send' in action:
                os.write(master, action['send'].encode())
            table_row = None
            if 'tableRow' in action:
                table_row = re.compile(r'^│ [› ] (' + re.escape(action['tableRow']) + r') +', re.MULTILINE)
            if 'wait' in action:
                try:
                    screen = screen_until(master, action['wait'], action.get('without'), table_row)
                except AssertionError as error:
                    raise AssertionError(f'{error}\nPrevious terminal frame: {screen[-2000:]!r}') from None
            if 'paged' in action:
                screen = page_until(master, screen, action['paged'])
            if 'layout' in action:
                frame = latest_frame(screen)
                for pattern in action['layout']:
                    assert re.search(pattern, frame), f'Expected rendered layout {pattern!r}:\n{frame}'
                if action.get('capture'):
                    print(frame)
            if table_row:
                click(master, screen, table_row)
            elif 'click' in action:
                click(master, screen, re.compile(re.escape(action['click'])))
            if 'select' in action:
                label = re.escape(action['select'])
                frame = latest_frame(screen)
                match = re.search(rf'(?<![\d.])([1-9])\. {label}[ \t]*(?=│|\r?$)', frame, re.MULTILINE)
                assert match, f'No numbered action {action["select"]!r}:\n{frame}'
                os.write(master, match[1].encode())
            if 'present' in action:
                assert os.path.isfile(action['present']), action
            if 'absent' in action:
                assert not os.path.exists(action['absent']), action
            if 'contents' in action:
                path, expected = action['contents']
                with open(path, encoding='utf-8') as file:
                    actual = file.read()
                    assert actual == expected, f'{path}: expected {expected!r}, received {actual!r}'
            if 'then' in action:
                os.write(master, action['then'].encode())
        wait_for_exit(master, pid)
    finally:
        os.close(master)
        try:
            if os.waitpid(pid, os.WNOHANG)[0] == 0:
                os.kill(pid, signal.SIGTERM)
                os.waitpid(pid, 0)
        except (ProcessLookupError, ChildProcessError):
            pass


drive(sys.argv[1], json.loads(sys.argv[2]), sys.argv[3], *map(int, sys.argv[4:]))
