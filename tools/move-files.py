#!/usr/bin/env python3
"""Move TypeScript files with `git mv` and rewrite every relative import that points at them (PLAN §16, R2).

usage: python3 tools/move-files.py OLD=NEW [OLD=NEW ...]      paths relative to the repo root, with extensions

Every .ts/.tsx file under src, test and tools is scanned: static `from '…'` / `import '…'` / `import('…')`
specifiers are resolved against the file's pre-move location and re-pointed at the target's post-move location.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

moves = {}
for arg in sys.argv[1:]:
    old, new = arg.split('=')
    moves[os.path.normpath(old)] = os.path.normpath(new)

files = []
for top in ('src', 'test', 'tools'):
    for d, _, names in os.walk(top):
        for n in names:
            if n.endswith(('.ts', '.tsx')):
                files.append(os.path.normpath(os.path.join(d, n)))
existing = set(files)


def resolve(from_file, spec):
    """The repo-relative file a relative specifier points at (pre-move), or None."""
    base = os.path.normpath(os.path.join(os.path.dirname(from_file), spec))
    for cand in (base, base + '.ts', base + '.tsx', os.path.join(base, 'index.ts'), os.path.join(base, 'index.tsx')):
        if cand in existing:
            return cand
    return None


def specifier(from_file, target, original):
    """A relative specifier from `from_file` to `target`, in the style of `original` (extension and /index kept as written)."""
    keep_index = original.rstrip('/').endswith('/index') or not os.path.basename(target).startswith('index.')
    t = target
    if original.endswith(('.ts', '.tsx')):
        pass
    else:
        t = re.sub(r'\.tsx?$', '', t)
        if not keep_index and t.endswith('/index'):
            t = t[: -len('/index')]
    rel = os.path.relpath(t, os.path.dirname(from_file))
    if not rel.startswith('.'):
        rel = './' + rel
    return rel


SPEC = re.compile(r"""((?:from|import)\s*\(?\s*)(['"])(\.{1,2}/[^'"]*)\2""")

for f in files:
    new_f = moves.get(f, f)
    src = open(f).read()

    def fix(m):
        target = resolve(f, m.group(3))
        if target is None:
            return m.group(0)
        target = moves.get(target, target)
        return m.group(1) + m.group(2) + specifier(new_f, target, m.group(3)) + m.group(2)

    out = SPEC.sub(fix, src)
    if out != src:
        open(f, 'w').write(out)

for old, new in moves.items():
    os.makedirs(os.path.dirname(new), exist_ok=True)
    subprocess.run(['git', 'mv', old, new], check=True)
    print(f'moved {old} -> {new}')
