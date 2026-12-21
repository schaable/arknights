#!/usr/bin/env python3
"""Compatibility entry point for scoped, checksum-guarded English synchronization.

The Node implementation owns source resolution and provenance. Run --help for
explicit keys/revision, dry-run/apply, refresh and recovery options.
"""
from pathlib import Path
import subprocess
import sys

if __name__ == '__main__':
    command = Path(__file__).with_suffix('.mjs')
    raise SystemExit(subprocess.call(['node', str(command), *sys.argv[1:]]))
