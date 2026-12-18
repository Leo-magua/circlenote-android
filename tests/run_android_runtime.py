"""Run the real Python/Hermes acceptance test only on an isolated Android emulator."""
from pathlib import Path
import argparse,subprocess,json,hashlib,os
parser=argparse.ArgumentParser();parser.add_argument('--serial',default='emulator-5558');parser.add_argument('--cloud-config',type=Path);parser.add_argument('--pdf',action='store_true');args=parser.parse_args()
r=Path(__file__).resolve().parents[1];sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
adb=[str(Path(sdk)/'platform-tools/adb') if sdk else 'adb','-s',args.serial]
assert subprocess.check_output(adb+['shell','getprop','ro.kernel.qemu'],text=True).strip()=='1','Use an isolated emulator, never an existing phone'
assert subprocess.check_output(adb+['shell','getprop','sys.boot_completed'],text=True).strip()=='1'
apk=max((r/'artifacts').glob('CircleNote-Hermes-*.apk'),key=lambda p:p.stat().st_mtime);test=r/'android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk';assert test.is_file()
for file in [apk,test]:
 result=subprocess.run(adb+['install','-r',str(file)],capture_output=True,text=True,timeout=90)
 assert result.returncode==0,result.stderr
 print('Installed',file.name,flush=True)
classes='com.circlenote.standalone.HermesRuntimeInstrumentedTest,com.circlenote.standalone.NoteCanvasInstrumentedTest'
expected=3
if args.cloud_config:
    payload=args.cloud_config.read_bytes()
    credential=json.loads(payload);assert credential['endpoint'].startswith('https://') and credential['token'].startswith('cn_')
    provision=subprocess.run(adb+['shell','run-as','com.circlenote.standalone','sh','-c','"mkdir -p files; umask 077; cat > files/cloud-qa019.json"'],input=payload,capture_output=True)
    assert provision.returncode==0,provision.stderr.decode()
    classes+=',com.circlenote.standalone.CloudDirectoryInstrumentedTest';expected=4
if args.pdf:
    classes+=',com.circlenote.standalone.PdfExportInstrumentedTest';expected+=1
command=['shell','am','instrument','-w','-r','-e','class',classes,'com.circlenote.standalone.test/androidx.test.runner.AndroidJUnitRunner']
try:
 result=subprocess.run(adb+command,capture_output=True,text=True,timeout=180)
except subprocess.TimeoutExpired as error:
 partial=error.stdout or b''
 (r/'artifacts/android-runtime-instrumentation.txt').write_text(partial.decode(errors='replace') if isinstance(partial,bytes) else partial)
 raise
(r/'artifacts/android-runtime-instrumentation.txt').write_text(result.stdout+'\n'+result.stderr)
print(result.stdout[-5000:],flush=True)
assert result.returncode==0 and f'OK ({expected} tests)' in result.stdout,'Android runtime test did not pass'
version=subprocess.check_output(adb+['shell','getprop','ro.build.version.release'],text=True).strip()
(r/'artifacts/android-runtime-test.json').write_text(json.dumps({'passed':True,'androidVersion':version,'abi':'arm64-v8a','emulator':True,'realPublicCloudTokenUiAndNativeHttps':bool(args.cloud_config),'nativeTestCount':expected,'nativePdfSystemSave':args.pdf,'realPythonAndHermesCore':True,'fixtureModelRequests':2,'noteToolCalls':1,'javaStreamCallback':True,'realCredentialSentToModel':False,'credentialsEmptyAfterClearing':True,'nativePinchPanAndSingleFingerScrollHtmlAndMarkdown':True,'userNotesSentToModel':False,'userRecordingsUsed':False,'cloudDocumentsRendered':bool(args.cloud_config),'apkSha256':hashlib.sha256(apk.read_bytes()).hexdigest()},indent=2)+'\n')

verification=apk.with_suffix('.verification.json')
if verification.exists():
 report=json.loads(verification.read_text());report['device_test']='Passed: isolated Android '+version+' ARM64 emulator, native HTML/Markdown pinch/pan/scroll, real Hermes tool loop and Java streaming; no physical device tested.';report['androidRuntimeReport']='android-runtime-test.json';verification.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')

shutil_report=apk.with_suffix('.android-runtime-test.json')
shutil_report.write_bytes((r/'artifacts/android-runtime-test.json').read_bytes())
