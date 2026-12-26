"""Optional, local-only process-tree sampling for the loopback soak test."""
import json
import subprocess
import sys
import time
from pathlib import Path

import psutil


def sample(root, tracked, cpu, started):
    children = []
    try:
        children = root.children(recursive=True)
    except psutil.NoSuchProcess:
        pass
    # Process equality includes creation time. Retain observed orphans until exit.
    tracked.update(children)
    rss = live = denied = 0
    for proc in [root, *tracked]:
        try:
            if not proc.is_running() or (not psutil.WINDOWS and proc.status() == psutil.STATUS_ZOMBIE):
                tracked.discard(proc)
                continue
            with proc.oneshot():
                mem = proc.memory_info().rss
                times = proc.cpu_times()
            cpu[proc] = times.user + times.system
            rss += mem
            if proc != root:
                live += 1
        except psutil.NoSuchProcess:
            tracked.discard(proc)
            continue
        except psutil.AccessDenied:
            denied += 1
    return dict(t=round(time.monotonic() - started, 3), children=live,
                rss=rss, cpuSeconds=sum(cpu.values()), denied=denied)


def main():
    if psutil.virtual_memory().available < 2 * 1024 ** 3:
        raise SystemExit('Insufficient available memory for sampling')
    started = time.monotonic()
    tracked, cpu, samples = set(), {}, []
    with subprocess.Popen(['node', 'scripts/soak.mjs', *sys.argv[1:]],
                          stdout=subprocess.PIPE, text=True) as child:
        line = child.stdout.readline().strip()
        if not line:
            return child.wait() or 1
        folder = Path(line)
        print(folder, flush=True)
        root = psutil.Process(child.pid)
        try:
            while child.poll() is None:
                tick = time.monotonic()
                samples.append(sample(root, tracked, cpu, started))
                time.sleep(max(0, tick + .1 - time.monotonic()))
        except KeyboardInterrupt:
            # The foreground Node driver receives the same console interrupt.
            child.wait()
        print(child.stdout.read().strip())
        exit_code = child.wait()
    deadline = time.monotonic() + 5
    while True:
        last = sample(root, tracked, cpu, started)
        samples.append(last)
        if not last['children'] or time.monotonic() >= deadline:
            break
        time.sleep(.1)
    summary = dict(samples=len(samples), meanIntervalMs=round(last['t'] * 1000 / len(samples), 1),
                   psutil=psutil.__version__, observedChildren=len(cpu.keys() - {root}),
                   peakChildren=max(s['children'] for s in samples),
                   peakTreeRss=max(s['rss'] for s in samples),
                   sampledCpuSeconds=last['cpuSeconds'], survivingChildren=last['children'],
                   deniedSamples=sum(s['denied'] for s in samples), exit=exit_code)
    (folder / 'tree.json').write_text(json.dumps(dict(summary=summary, samples=samples), indent=2))
    print(summary)
    return exit_code or int(bool(last['children'] or last['denied']))


if __name__ == '__main__':
    sys.exit(main())
