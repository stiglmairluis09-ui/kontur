"""Puts new app code into an IPA that a Mac has compiled before.

Most changes only touch the interface, the app code and texts for the system in Info.plist. All of them are
plain files inside the IPA, so the compiled part can stay as it is and no Mac is needed. As soon as the compiled part itself changes, a Mac has to build.

  python3 tools/ipa.py native [commit]                 prints a fingerprint of everything that gets compiled
  python3 tools/ipa.py swap <old.ipa> <export> <new>   replaces code, interface and version, then checks the result
"""
import hashlib, json, os, plistlib, shutil, struct, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = 'Payload/Kontur.app/'


def native(commit=None):
    """Packages, app settings, plugins and icons decide about the compiled part. Version numbers and Info.plist do not."""
    def read(name):
        if commit is None:
            with open(os.path.join(HERE, name), 'rb') as f: return f.read()
        return subprocess.run(['git', 'show', f'{commit}:mobile/{name}'], cwd=HERE, check=True, capture_output=True).stdout
    app = json.loads(read('app.json'))['expo']; app.pop('version', None); app.pop('android', None); app['ios'].pop('buildNumber', None); app['ios'].pop('infoPlist', None)
    app['platforms'] = ['ios']
    lock = {k: [v.get('version'), v.get('integrity')] for k, v in json.loads(read('package-lock.json'))['packages'].items() if k}
    parts = [app, lock, json.loads(read('package.json')).get('expo')]
    h = hashlib.sha256(json.dumps(parts, sort_keys=True).encode())
    for name in ('plugins/ios-lean.js', 'assets/icon.png', 'assets/adaptive.png'): h.update(read(name))
    return h.hexdigest()


def swap(old, export, new):
    with open(os.path.join(HERE, 'app.json'), encoding='utf-8') as f: want = json.load(f)['expo']
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(['unzip', '-q', old, '-d', t], check=True); app = os.path.join(t, APP)
        shutil.copyfile(os.path.join(export, 'main.jsbundle'), os.path.join(app, 'main.jsbundle'))
        shutil.rmtree(os.path.join(app, 'assets/assets')); shutil.copytree(os.path.join(export, 'assets/assets'), os.path.join(app, 'assets/assets'))
        c, p = os.path.join(app, 'EXConstants.bundle/app.config'), os.path.join(app, 'Info.plist')
        with open(c, encoding='utf-8') as f: conf = json.load(f)
        with open(p, 'rb') as f: info = plistlib.load(f)
        for k in conf['ios'].get('infoPlist') or {}: info.pop(k, None)
        info.update(want['ios'].get('infoPlist') or {}); info['CFBundleShortVersionString'], info['CFBundleVersion'] = want['version'], want['ios']['buildNumber']
        with open(p, 'wb') as f: plistlib.dump(info, f, fmt=plistlib.FMT_BINARY, sort_keys=False)
        conf['version'] = want['version']; conf['ios'] = {**conf['ios'], 'buildNumber': want['ios']['buildNumber'], 'infoPlist': want['ios'].get('infoPlist')}; conf['android']['versionCode'] = want['android']['versionCode']
        if conf['ios']['infoPlist'] is None: del conf['ios']['infoPlist']
        with open(c, 'w', encoding='utf-8') as f: json.dump(conf, f, separators=(',', ':'), ensure_ascii=False)
        if os.path.exists(new): os.remove(new)
        subprocess.run(['zip', '-qry', os.path.abspath(new), 'Payload'], cwd=t, check=True)
    try: check(old, new, export, want, conf)
    except BaseException: os.remove(new); raise


def check(old, new, export, want, conf):
    """Everything that is compiled must be the same as before, byte for byte, with the same permissions"""
    with zipfile.ZipFile(old) as a, zipfile.ZipFile(new) as b:
        assert b.testzip() is None
        A, B = ({i.filename: (i.external_attr >> 16, i.CRC) for i in z.infolist()} for z in (a, b))
        mine = {APP + n for n in ('main.jsbundle', 'Info.plist', 'EXConstants.bundle/app.config')}
        rest = lambda x: {k: v for k, v in x.items() if k not in mine and not k.startswith(APP + 'assets/assets/')}
        assert rest(A) == rest(B), 'a compiled file is different'
        assert all(A[k][0] == B[k][0] for k in mine), 'permissions are different'
        code, before = b.read(APP + 'main.jsbundle'), a.read(APP + 'main.jsbundle')
        assert struct.unpack('<QI', code[:12]) == struct.unpack('<QI', before[:12]), 'the engine in the app needs another bytecode version'
        with open(os.path.join(HERE, 'assets/app.html'), 'rb') as f: assert b.read(APP + 'assets/assets/app.html') == f.read(), 'the interface is not the current one'
        info = plistlib.loads(b.read(APP + 'Info.plist')); assert info['CFBundleIdentifier'] == want['ios']['bundleIdentifier']
        for k, v in (want['ios'].get('infoPlist') or {}).items(): assert info[k] == v, f'Info.plist says something else about {k}'
        off = [k for k in want if k != 'platforms' and conf.get(k) != want[k]]; assert not off, f'app.json says something else about {off}'
    print(f"Kontur {info['CFBundleShortVersionString']} ({info['CFBundleVersion']}), {len(B)} files, {os.path.getsize(new):,} bytes, compiled part unchanged")


if __name__ == '__main__':
    if sys.argv[1] == 'native': print(native(*sys.argv[2:3]))
    elif sys.argv[1] == 'swap': swap(*sys.argv[2:5])
