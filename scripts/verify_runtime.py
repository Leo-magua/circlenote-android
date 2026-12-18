"""Inspect the packaged Python runtime, core, licenses and ELF dependency closure."""
from pathlib import Path
import zipfile,io,json,struct,hashlib,xml.etree.ElementTree as E
root=Path(__file__).resolve().parents[1];apk=max((root/'artifacts').glob('CircleNote-Hermes-*.apk'),key=lambda p:p.stat().st_mtime);libs={};archives=[];packages={}
with zipfile.ZipFile(apk) as z:
 for name in z.namelist():
  if name.endswith('.so'):libs[name.split('/')[-1]]=z.read(name)
  if 'chaquopy' not in name or not name.endswith(('.zip','.imy')):continue
  try:
   with zipfile.ZipFile(io.BytesIO(z.read(name))) as sub:
    names=sub.namelist();archives.append({'path':name,'entries':len(names),'runAgent':any(x.endswith('run_agent.py') for x in names),'adapter':any(x.endswith('circlenote_hermes.py') for x in names),'upstreamLicense':'LICENSE' in names})
    assert not any('__pycache__' in n or '/.venv/' in n or n.endswith('auth.json') for n in names if not n.endswith('/'))
    for child in names:
     if child.endswith('.so'):libs[child.split('/')[-1]]=sub.read(child)
     if child.endswith('.dist-info/METADATA'):
      meta=sub.read(child).decode();fields={line.split(': ',1)[0]:line.split(': ',1)[1] for line in meta.splitlines() if line.startswith(('Name: ','Version: '))};packages[fields['Name']]=fields['Version']
  except zipfile.BadZipFile:pass
 assert all(b'qa-only-not-a-service-key' not in z.read(n) for n in z.namelist() if n.startswith('assets/public/assets/') and n.endswith('.js'))
assert any(a['runAgent'] and a['adapter'] and a['upstreamLicense'] for a in archives)
assert packages['pydantic_core']=='2.46.4';assert packages['jiter']=='0.15.0'
def dependencies(data):
 assert data[:4]==b'\x7fELF' and data[4]==2 and struct.unpack_from('<H',data,18)[0]==183,'Not an Android ARM64 ELF library'
 shoff=struct.unpack_from('<Q',data,40)[0];ents,count,_=struct.unpack_from('<HHH',data,58);sections=[struct.unpack_from('<IIQQQQIIQQ',data,shoff+i*ents) for i in range(count)]
 for sh in sections:
  if sh[1]!=6:continue
  strings_section=sections[sh[6]];strings=data[strings_section[4]:strings_section[4]+strings_section[5]];needed=[]
  for off in range(sh[4],sh[4]+sh[5],16):
   tag,val=struct.unpack_from('<QQ',data,off)
   if tag==1:needed.append(strings[val:strings.find(b'\0',val)].decode())
  return needed
 return []
report={name:dependencies(data) for name,data in libs.items()};system={'libc.so','libm.so','libdl.so','liblog.so','libandroid.so','libz.so','libstdc++.so'}
missing={name:[dep for dep in required if dep not in libs and dep not in system] for name,required in report.items()};missing={name:value for name,value in missing.items() if value};assert not missing,missing
stats={'tests':0,'failures':0,'errors':0,'skipped':0}
for path in (root/'android/app/build/test-results/testDebugUnitTest').glob('TEST-*.xml'):
 tree=E.parse(path).getroot()
 for field in stats:stats[field]+=int(tree.get(field,'0'))
# Require the full current suite and allow additional tests as the application grows.
assert stats['tests'] >= 74 and not any(stats[k] for k in ('failures','errors','skipped')), stats
out={'apk':apk.name,'bytes':apk.stat().st_size,'sha256':hashlib.sha256(apk.read_bytes()).hexdigest(),'archives':archives,'nativeDependencies':report,'resolvedPackages':packages,'unresolvedNonSystemDependencies':missing,'physicalAndroidTest':False,'androidJvm':stats}
(root/'artifacts/runtime-layout.json').write_text(json.dumps(out,indent=2)+'\n')
(root/'resolved-android-requirements.txt').write_text('# Resolved package versions in this verified APK. Android build sources: Chaquopy and Flet.\n'+'\n'.join(f'{name}=={version}' for name,version in sorted(packages.items()))+'\n')
print(json.dumps({'apk':apk.name,'bytes':out['bytes'],'embeddedCore':True,'nativeLibraries':len(libs),'resolvedPackages':len(packages),'androidJvm':stats}))
