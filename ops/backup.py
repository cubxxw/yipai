"""Take a consistent online copy, including the SQLite write-ahead log."""
import datetime
import os
from pathlib import Path
import sqlite3

os.umask(0o077)
folder = Path('/var/backups/yipai')
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')
pending = folder / (stamp + '.partial')
with sqlite3.connect('file:/var/lib/yipai/play.sqlite?mode=ro', uri=True) as source:
    with sqlite3.connect(pending) as target:
        source.backup(target)
        if target.execute('PRAGMA quick_check').fetchone() != ('ok',):
            raise RuntimeError('Backup integrity check failed')
        target.execute('PRAGMA journal_mode=DELETE')
target.close()
source.close()
pending.rename(folder / (stamp + '.sqlite'))
for old in sorted(folder.glob('????????-??????.sqlite'))[:-14]:
    old.unlink()
