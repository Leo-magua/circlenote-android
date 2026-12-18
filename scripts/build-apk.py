#!/usr/bin/env python3
"""Build the independent embedded-Hermes APK; preserve previously archived APKs."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import zipfile
import shutil
import subprocess
from datetime import datetime
from zoneinfo import ZoneInfo

parser=argparse.ArgumentParser()
parser.add_argument('--offline',action='store_true',help='Use already cached Gradle dependencies.')
options=parser.parse_args()
root=Path(__file__).resolve().parents[1]
seed_target=root/'android/app/src/main/assets/test-presets.json'
if seed_target.exists():
    raise ValueError('Remove local test-presets.json before building the standalone app')
env=os.environ.copy()
env.setdefault('JAVA_HOME',str(Path.home()/'jdk-21/Contents/Home'))
env.setdefault('ANDROID_HOME',str(Path.home()/'android-sdk'))
sdk=Path(env['ANDROID_HOME'])
java=Path(env['JAVA_HOME'])/'bin/java'
assert java.is_file(),'Set JAVA_HOME to an existing JDK 21+.'
assert sdk.is_dir(),'Set ANDROID_HOME to the existing Android SDK.'
env['PATH']=str(java.parent)+os.pathsep+env.get('PATH','')
node=shutil.which('node',path=env['PATH'])
assert node,'Node.js 22+ is required.'
cli=root/'node_modules/@capacitor/cli/bin/capacitor'
assert cli.is_file(),'Run npm ci in the mobile project first.'
assert (root/'android/gradlew').is_file(),'Android sources are missing.'
(root/'android/local.properties').write_text('sdk.dir='+str(sdk)+'\n')
subprocess.run(['npm','run','build:hermes'],cwd=root,env=env,check=True)
subprocess.run([node,str(cli),'sync','android'],cwd=root,env=env,check=True)
command=['./gradlew','--no-daemon','assembleDebug','lintDebug','testDebugUnitTest']
if options.offline:command.insert(1,'--offline')
subprocess.run(command,cwd=root/'android',env=env,check=True)
source=root/'android/app/build/outputs/apk/debug/app-debug.apk'
assert source.is_file(),'Gradle did not produce an APK.'
with zipfile.ZipFile(source) as archive:
    assert not any(n.startswith('assets/project-snapshot/') for n in archive.namelist())
    assert 'assets/test-presets.json' not in archive.namelist()
    config=json.loads(archive.read('assets/capacitor.config.json'))
    assert 'server' not in config,'Offline APK must not load a remote page.'
    assert config['appId']=='com.circlenote.standalone'
    assert not any(n.endswith(('.onnx','.aar')) or 'sherpa' in n.lower() or 'voice-asr' in n or 'voice-punctuation' in n for n in archive.namelist()),'Unexpected bundled inference model/runtime'
    assert source.stat().st_size < 160_000_000,'Hermes package is unexpectedly large'
    assert archive.getinfo('assets/public/index.html').file_size>100
    dex=b''.join(archive.read(n) for n in archive.namelist() if re.fullmatch(r'classes[0-9]*\.dex',n))
    assert b'CloudAsrPlugin' in dex and b'LocalNotebookPlugin' in dex and b'HermesPlugin' in dex
    assert b'VoiceAsrPlugin' not in dex
    assert any(n.startswith('lib/arm64-v8a/libpython3.13') for n in archive.namelist()), 'Embedded Python is missing'
    assert any('chaquopy' in n and 'requirements' in n for n in archive.namelist()), 'Python dependencies are missing'

tools=sorted((sdk/'build-tools').iterdir(),key=lambda p:tuple(int(n) for n in re.findall(r'\d+',p.name)))
assert tools,'Android SDK build-tools are missing.'
build_tools=tools[-1]
signature=subprocess.run([str(build_tools/'apksigner'),'verify','--verbose',str(source)],env=env,check=True,capture_output=True,text=True).stdout
badging=subprocess.run([str(build_tools/'aapt'),'dump','badging',str(source)],env=env,check=True,capture_output=True,text=True).stdout
assert "name='com.circlenote.standalone'" in badging,'Unexpected package ID.'
assert "sdkVersion:'24'" in badging,'Unexpected minimum SDK.'
assert "launchable-activity: name='com.circlenote.standalone.MainActivity'" in badging,'Launcher missing.'
stamp=datetime.now(ZoneInfo('America/Los_Angeles')).strftime('%Y%m%d')
version=re.search(r'versionName\s+"([^"]+)"',(root/'android/app/build.gradle').read_text()).group(1)
output=root/'artifacts'/f'CircleNote-Hermes-{version}-{stamp}.apk'
output.parent.mkdir(exist_ok=True)
digest=hashlib.sha256(source.read_bytes()).hexdigest()
if output.exists() and hashlib.sha256(output.read_bytes()).hexdigest()!=digest:
    output=output.with_name(output.stem+'-'+digest[:12]+output.suffix)
# Never replace a previous archive, even when rebuilding the same version/date.
try:
    with output.open('xb') as destination, source.open('rb') as origin:
        shutil.copyfileobj(origin,destination)
except FileExistsError:
    assert hashlib.sha256(output.read_bytes()).hexdigest()==digest,'Archive name collision; existing APK retained.'
output.with_suffix('.apk.sha256').write_text(f'{digest}  {output.name}\n')
report={'file':output.name,'bytes':output.stat().st_size,'sha256':digest,'signature':signature,'badging':badging,'config':json.loads((root/'capacitor.config.json').read_text()),'device_test':'Run tests/run_android_runtime.py on an isolated ARM64 emulator; report is bound to APK SHA256.','localModelsBundled':False,'localModelInferenceBundled':False,'independentPackage':'com.circlenote.standalone','bundledTemporaryTestCredentials':False,'embeddedAgent':'Hermes Agent 0.20.5','pythonRuntime':'3.13'}
output.with_suffix('.verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print('APK:',output)
print('SHA256:',digest)
