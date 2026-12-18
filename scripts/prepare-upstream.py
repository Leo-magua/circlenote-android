#!/usr/bin/env python3
"""Restore the public Hermes runtime subset at the exact recorded commit."""
from pathlib import Path
import argparse,json,subprocess,tempfile,shutil
root=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--source',type=Path,help='Optional clean local checkout of the same public upstream commit.')
args=p.parse_args();meta=json.loads((root/'upstream.json').read_text());target=root/'vendor/hermes-agent';marker=target/'.upstream-commit'
if target.exists():
 if marker.is_file() and marker.read_text().strip()==meta['commit'] and all((target/f).is_file() for f in ['LICENSE','run_agent.py','hermes_cli/__init__.py']):print('Hermes dependency is ready:',meta['commit']);raise SystemExit(0)
 raise SystemExit('Existing vendor directory retained. Move it aside manually before restoring the recorded commit.')
target.parent.mkdir(parents=True,exist_ok=True)
work=Path(tempfile.mkdtemp(prefix='.hermes-prepare-',dir=target.parent));checkout=args.source.resolve() if args.source else work/'upstream';runtime=work/'runtime'
try:
 if args.source:
  assert checkout.is_dir(),'Source checkout missing'
 else:
  for command in [['init','--quiet',str(checkout)],['-C',str(checkout),'remote','add','origin','https://github.com/'+meta['name']+'.git'],['-C',str(checkout),'fetch','--depth','1','origin',meta['commit']],['-C',str(checkout),'checkout','--quiet','--detach','FETCH_HEAD']]:subprocess.run(['git']+command,check=True)
 assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=checkout,text=True).strip()==meta['commit'],'Wrong upstream commit'
 subprocess.run(['git','diff','--exit-code','HEAD'],cwd=checkout,check=True,stdout=subprocess.DEVNULL)
 runtime.mkdir()
 for name in ['agent','tools','hermes_cli','gateway','cron','plugins']:
  shutil.copytree(checkout/name,runtime/name,ignore=shutil.ignore_patterns('__pycache__','*.pyc','.git','node_modules'))
 for file in list(checkout.glob('*.py'))+[checkout/'LICENSE',checkout/'README.md',checkout/'pyproject.toml']:
  shutil.copy2(file,runtime/file.name)
 (runtime/'.upstream-commit').write_text(meta['commit']+'\n');runtime.rename(target)
 print('Prepared Hermes runtime',meta['version'],'at',meta['commit'])
finally:
 shutil.rmtree(work)
