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


# The cat scratches with a paw beside its ear.
FRAME_HEADER = re.compile(r'(?: */\\_/\\(?: \(\))? +██[^\r\n]*|^Kitia \S+)\r?$', re.MULTILINE)
# Ink wraps every repaint in a synchronized update, which tells a whole frame from one still being written.
REPAINT = re.compile(rb'\x1b\[\?2026h(.*?)\x1b\[\?2026l', re.DOTALL)
# Colors and moves, then the start and the end of a link.
CONTROL = re.compile(rb'\x1b\[[0-?]*[ -/]*[@-~]|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)')
# A terminal whose buffer fills up in the middle of a line break writes its carriage return again.
REPEATED_RETURN = re.compile(rb'\r+\n')
BRAND_ROWS = 6
# Asks where the cursor is, right after moving it there. A terminal tells it, and the dashboard waits for that.
CURSOR_QUESTION = re.compile(rb'\x1b\[(\d+);(\d+)H\x1b\[6n')
OUTPUT = re.compile(rb'%s|%s' % (REPAINT.pattern, CURSOR_QUESTION.pattern), re.DOTALL)
DIALOG_TITLE = re.compile(r'┌─ .+? ─|RESOURCE REVISIONS')
DIALOG_BUTTON = re.compile(r'│ [A-Z]+(?: [A-Z]+)* │')
# How long, in seconds, a screen that does not move at all is given to ask where the cursor is.
STILL = 0.3


def body(frame):
    # The mascot moves on its own, so its rows never tell whether the screen answered an input.
    return frame.split('\n', BRAND_ROWS)[-1] if FRAME_HEADER.match(frame) else frame


class Terminal:
    def __init__(self, master):
        self.master = master
        self.pending = b''
        self.frame = ''
        self.dialog = []
        self.repaints = 0
        self.asked = False
        self.answered = None

    def show(self, text):
        header = FRAME_HEADER.search(text)
        if not text.strip():
            return
        self.frame = text[header.start():] if header else text
        title = DIALOG_TITLE.findall(self.frame)
        dialog = title and title + DIALOG_BUTTON.findall(self.frame)
        if dialog != self.dialog:
            self.dialog, self.repaints, self.asked = dialog, 0, False
        self.repaints += 1

    def report_cursor(self, row, column):
        self.asked = True
        os.write(self.master, b'\x1b[%s;%sR' % (row, column))

    def takes_keys(self, still):
        # The dashboard asks where the cursor is after the first frame of a dialog that must be seen before it is answered,
        # or after the next one: when two more frames bring no question, it is another dialog. The answer is sent at once,
        # so a key that follows counts.
        return not self.dialog or self.asked or self.repaints > 2 or still >= STILL

    def write(self, text):
        self.answered = body(self.frame)
        os.write(self.master, text.encode())

    def resize(self, columns, rows):
        self.answered = body(self.frame)
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))

    def read(self, seconds):
        # Reads all that is available, so that a repaint is parsed once and not once per kilobyte.
        while select.select([self.master], [], [], seconds)[0]:
            try:
                chunk = os.read(self.master, 65536)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                return False
            if not chunk:
                return False
            self.pending += chunk
            seconds = 0
        end = 0
        for output in OUTPUT.finditer(self.pending):
            end = output.end()
            repaint, row, column = output.groups()
            if repaint is None:
                self.report_cursor(row, column)
            else:
                self.show(REPEATED_RETURN.sub(b'\r\n', CONTROL.sub(b'', repaint)).decode(errors='replace'))
        self.pending = self.pending[end:]
        return True

    def rest(self, seconds):
        # Gives the dashboard time to act on an input that must change nothing.
        until = time.monotonic() + seconds
        while time.monotonic() < until and self.read(max(0, until - time.monotonic())):
            pass

    def settle(self, accept, quiet=0.08, unchanged=False, within=8):
        # A visible frame precedes Ink's passive input subscriptions: act on it only once its text holds still. The
        # wordmark repaints for its colors alone, so silence is not the signal. After an input, a frame that still
        # shows the previous text is not the answer. Only a step that expects no change accepts it, after two seconds.
        started = held = drawn = time.monotonic()
        previous, self.answered = self.answered, None
        while time.monotonic() < started + within:
            shown = body(self.frame)
            repaints = self.repaints
            opened = self.read(quiet)
            now = time.monotonic()
            if self.repaints != repaints:
                drawn = now
            if body(self.frame) != shown:
                held = now
            fresh = previous is None or body(self.frame) != previous or (unchanged and now > started + 2)
            if fresh and now >= held + quiet and self.takes_keys(now - drawn) and accept(self.frame):
                return True
            if not opened:
                return False
        return False

    def wait(self, pattern, without=None, *rows, unchanged=False, within=8):
        required = pattern if isinstance(pattern, list) else [pattern]

        def visible(frame):
            return (
                all(item in frame for item in required)
                and (without is None or without not in frame)
                and all(row.search(frame) for row in rows)
            )

        if not self.settle(visible, unchanged=unchanged, within=within):
            excluded = '' if without is None else f' without {without!r}'
            listed = ''.join(f' and row {row.pattern!r}' for row in rows)
            raise AssertionError(f'Expected terminal text {pattern!r}{listed}{excluded}; latest frame:\n{self.frame}')

    def page_until(self, required):
        # Pages through the details, as a user would, until the text is on screen.
        for _ in range(12):
            self.settle(lambda _frame: True, quiet=0.3, unchanged=True)
            if all(item in self.frame for item in required):
                return
            self.write('\x1b[6~')
        raise AssertionError(f'No details page shows {required!r}:\n{self.frame}')

    def report(self, target, *gestures, frame=None):
        for row, line in enumerate((frame or self.frame).split('\n'), 1):
            match = target.search(line)
            if not match:
                continue
            column = match.start(target.groups) + 1
            for button, end in gestures:
                # SGR input can arrive in more than one read.
                self.write('\x1b[<')
                self.write(f'{button};{column};{row}{end}')
            return
        raise AssertionError(f'No visible mouse target {target.pattern!r}:\n{frame or self.frame}')

    def click(self, target, frame=None):
        self.report(target, (0, 'm'), frame=frame)

    def wheel(self, label, notches):
        button = 65 if notches > 0 else 64
        self.report(re.compile(re.escape(label)), *[(button, 'M')] * abs(notches))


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
        return os.waitstatus_to_exitcode(status), tail.decode(errors='replace')
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


def numbered(frame, action):
    label = re.escape(action)
    match = re.search(rf'(?<![\d.])([1-9])\. {label}[ \t]*(?=│|\r?$)', frame, re.MULTILINE)
    assert match, f'No numbered action {action!r}:\n{frame}'
    return match[1]


def clickable(label):
    # A leading border tells a button from the same words elsewhere; the click lands on the button itself.
    border = '│ ' if label.startswith('│ ') else ''
    return re.compile(f'{border}({re.escape(label[len(border):])})')


def check_files(action):
    if 'present' in action:
        assert os.path.isfile(action['present']), action
    if 'absent' in action:
        assert not os.path.exists(action['absent']), action
    if 'contents' in action:
        path, expected = action['contents']
        with open(path, encoding='utf-8') as file:
            actual = file.read()
            assert actual == expected, f'{path}: expected {expected!r}, received {actual!r}'


def perform(terminal, action, remembered):
    if 'current' in action and all(item in terminal.frame for item in action['wait']):
        terminal.write(action['then'])
        return
    if 'resize' in action:
        terminal.resize(*action['resize'])
    if 'send' in action:
        terminal.write(action['send'])
    table_row = None
    if 'tableRow' in action:
        table_row = re.compile(r'^ ?│ ?[› ] +(' + re.escape(action['tableRow']) + r') +', re.MULTILINE)
    if 'wait' in action:
        previous = terminal.frame
        rows = [re.compile(row) for row in action.get('rows', [])] + ([table_row] if table_row else [])
        try:
            options = {key: action[key] for key in ('unchanged', 'within') if key in action}
            terminal.wait(action['wait'], action.get('without'), *rows, **options)
        except AssertionError as error:
            raise AssertionError(f'{error}\nPrevious terminal frame:\n{previous}') from None
    if 'paged' in action:
        terminal.page_until(action['paged'])
    if 'layout' in action:
        for pattern in action['layout']:
            assert re.search(pattern, terminal.frame), f'Expected rendered layout {pattern!r}:\n{terminal.frame}'
        if action.get('capture'):
            print(terminal.frame)
    if 'remember' in action:
        remembered[action['remember']] = terminal.frame
    if 'same' in action:
        expected = body(remembered[action['same']])
        assert body(terminal.frame) == expected, f'Expected the same screen:\n{expected}\nReceived:\n{terminal.frame}'
    if table_row:
        terminal.click(table_row)
    elif 'click' in action:
        terminal.click(clickable(action['click']), remembered.get(action.get('clickIn')))
    if 'wheel' in action:
        terminal.wheel(*action['wheel'])
    if 'select' in action:
        terminal.write(numbered(terminal.frame, action['select']))
    check_files(action)
    if 'write' in action:
        path, contents = action['write']
        with open(path, 'w', encoding='utf-8') as file:
            file.write(contents)
    if 'then' in action:
        terminal.write(action['then'])
    if 'pause' in action:
        terminal.rest(action['pause'])


# The default size is the smallest the dashboard accepts.
def drive(executable, actions, cwd, rows=50, columns=140, status=0):
    pid, master = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        os.execv(executable, [executable, 'dashboard'])
    try:
        terminal = Terminal(master)
        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
        remembered = {}
        # The page is also drawn behind LOADING, which takes no keys.
        actions[0].setdefault('without', 'LOADING')
        for action in actions:
            perform(terminal, action, remembered)
        exited, tail = wait_for_exit(master, pid)
        assert exited == status, f'Dashboard exited with {exited}, expected {status}: {tail}'
        if status:
            print(tail)
    finally:
        os.close(master)
        try:
            if os.waitpid(pid, os.WNOHANG)[0] == 0:
                os.kill(pid, signal.SIGTERM)
                os.waitpid(pid, 0)
        except (ProcessLookupError, ChildProcessError):
            pass


drive(sys.argv[1], json.loads(sys.argv[2]), sys.argv[3], *map(int, sys.argv[4:]))
