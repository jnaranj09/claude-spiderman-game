#!/usr/bin/env python3
"""What tools/motion-check/play.cjs wrote down: how often his arms go past the joint limits in flight, and how smoothly they move.

    python3 tools/motion-check/report.py <play.json> [<another.json>] [--worst 10] [--past 8]

With two of them (the version before, then now) the counts are side by side. The worst moments are the last one's, each with the seed and
the time to film it at (film.cjs)."""
import argparse, json
import numpy as np

FLYING = ('on web', 'shooting', 'air', 'trick', 'zip', 'glide', 'dive', 'hop')
IN_AIR = ('air', 'trick', 'zip', 'glide', 'dive', 'hop')


def moments(runs, least):
    """Every stretch of frames with an arm more than `least` degrees past a limit, as its worst frame"""
    found = []
    for run in runs:
        rows = run['rows']
        for k in (0, 1):
            now = None
            for i, row in enumerate(rows):
                arm = row[6][k][0]; reach, turn = arm[7], abs(arm[8]); past = max(reach, turn)
                if row[1].startswith(FLYING) and past > least and not row[7]:
                    if now is None: now = dict(seed=run['seed'], arm='LR'[k], frames=0, past=0)
                    now['frames'] += 1
                    if past > now['past']:
                        came = next((r[1] for r in reversed(rows[:i]) if r[1] != row[1]), '')
                        hand = '' if row[1].startswith(IN_AIR) else 'web arm' if (1 if k == 0 else -1) == row[2] else 'free arm'
                        now.update(past=past, what='reach' if reach >= turn else 'elbow', time=row[0], doing=row[1], came=came, hand=hand, bend=arm[6], pose=max(row[6][k][1][7], abs(row[6][k][1][8])))
                elif now:
                    found.append(now); now = None
            if now: found.append(now)
    return found


def motion(runs):
    """How far each arm turns from frame to frame (degrees), and how suddenly his hands change speed (cm a frame, a frame)"""
    turns, jolts = [], []
    for run in runs:
        fly = np.array([r[1].startswith(FLYING) and not r[7] for r in run['rows']])
        for k in (0, 1):
            a = np.array([r[6][k][0][:7] for r in run['rows']], float); d, f = a[:, :3], a[:, 3:6]
            d = d / np.linalg.norm(d, axis=1)[:, None]; f = f - (f * d).sum(1)[:, None] * d; f /= np.linalg.norm(f, axis=1)[:, None]
            M = np.stack([d, f, np.cross(d, f)], 2); R = np.einsum('nji,njk->nik', M[:-1], M[1:])
            turns.append(np.degrees(np.arccos(np.clip((np.trace(R, axis1=1, axis2=2) - 1) / 2, -1, 1)))[fly[1:]])
            bend = np.radians(a[:, 6])[:, None]; hand = 0.3 * d + 0.33 * (d * np.cos(bend) + f * np.sin(bend))
            jolts.append(np.linalg.norm(np.diff(hand, 2, axis=0), axis=1)[fly[2:]] * 100)
    return np.concatenate(turns), np.concatenate(jolts)


ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ask.add_argument('plays', nargs='+'); ask.add_argument('--worst', type=int, default=10); ask.add_argument('--past', type=float, default=8)
given = ask.parse_args()
lines, last = [], None
for file in given.plays:
    runs = json.load(open(file)); last = found = moments(runs, given.past); turns, jolts = motion(runs)
    count = lambda what, least: sum(m['what'] == what and m['past'] > least for m in found)
    lines.append([f"{runs[0].get('version', file)} ({sum(len(r['rows']) for r in runs) / 3600:.0f} min)", count('elbow', given.past), sum(m['past'] > 30 for m in found), sum(m['past'] > 60 for m in found),
                  count('reach', given.past), int((turns > 45).sum()), int((turns > 60).sum()), int((jolts > 12).sum())])
names = ['', f'elbow pointing where it can\'t (> {given.past:g} deg)', 'any limit, > 30 deg past', 'any limit, > 60 deg past', f'reaching too far (> {given.past:g} deg)',
         'arm turning > 45 deg in a frame', 'arm turning > 60 deg in a frame', 'hand jolting > 12 cm']
for i, name in enumerate(names): print(f'{name:44}' + ''.join(f'{str(line[i]):>18}' for line in lines))
if given.worst: print(f'\nthe worst of {lines[-1][0]}: seed,time to film it at')
for m in sorted(last, key=lambda m: -m['past'])[:given.worst]:
    print(f"  {m['seed']},{m['time']:<8} {m['arm']} {m['what']} {m['past']} past for {m['frames']} frames: {m['came']} -> {m['doing']} {m['hand']}, elbow bent {m['bend']}, the pose itself {m['pose']} past")
