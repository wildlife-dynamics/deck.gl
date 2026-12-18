"""Create a stable ZIP with fixed timestamps and a reviewed allowlist."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib
root=Path(__file__).resolve().parent.parent
allowed=['LICENSE','README.md','package.json','package-lock.json','serve.mjs','index.html','example.js','style.css','candidate.patch','scripts/build.mjs','scripts/package.py']
files=[root/name for name in allowed]
files+=sorted(path for path in (root/'scripts/license-overrides').rglob('*') if path.is_file())
files+=sorted(path for path in (root/'vendor').rglob('*') if path.is_file())
for mode in ['stock','candidate']:
    if not (root/f'vendor/deck-{mode}.js').is_file(): raise SystemExit(f'Missing {mode} bundle')
output=root.parent/'deck-multicanvas-upstream.zip'
with ZipFile(output,'w',compression=ZIP_DEFLATED,compresslevel=9) as archive:
    for path in files:
        info=ZipInfo('deck-multicanvas-upstream/'+path.relative_to(root).as_posix(),date_time=(2026,1,1,0,0,0))
        info.compress_type=ZIP_DEFLATED
        info.external_attr=0o100644 << 16
        archive.writestr(info,path.read_bytes(),compress_type=ZIP_DEFLATED,compresslevel=9)
print(f'{output.name} {output.stat().st_size} bytes sha256 {hashlib.sha256(output.read_bytes()).hexdigest()}')
