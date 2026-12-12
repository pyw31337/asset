import pathlib

E = pathlib.Path('.')
TARGET = E / 'css/lets-design-system.css'
assert TARGET.exists(), 'target missing'
size = TARGET.stat().st_size
assert 5000 <= size <= 200000, size

refs = []
for p in E.rglob('*'):
    if not p.is_file() or p == TARGET or '.git' in p.parts:
        continue
    if str(p) == 'docs/LETS_DESIGN_SYSTEM_ADOPTION.md':
        continue
    if str(p) in {'scripts/_ds_transform.py', '.github/workflows/_ds-transform.yml'}:
        continue
    if p.suffix.lower() not in {'.html', '.js', '.css', '.json', '.md', '.py', '.yml', '.yaml', '.txt'}:
        continue
    try:
        if 'lets-design-system.css' in p.read_text(errors='ignore'):
            refs.append(str(p))
    except OSError:
        pass
assert not refs, f'still referenced: {refs}'
TARGET.unlink()
print('deleted css/lets-design-system.css', size, 'bytes; references 0 (doc mention excluded)')
