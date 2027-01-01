import argparse
import hashlib
import http.client
import io
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
import uuid
import zipfile
from pathlib import Path

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def normalized(data):
    return sha(data.replace(b'\r\n', b'\n'))

def safe_path(base, relative):
    require(relative and not relative.startswith('/') and '\\' not in relative and ':' not in relative, 'Unexpected file path')
    current = base
    for part in relative.split('/'):
        require(part not in ('', '.', '..'), 'Unexpected path component')
        current = current / part
        require(not current.is_symlink(), 'Symlink in update path ' + str(current))
    return current

def write_file(dest, data, metadata=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.party-', dir=str(dest.parent))
    try:
        with os.fdopen(fd, 'wb') as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        if metadata and hasattr(os, 'chown') and os.geteuid() == 0:
            os.chown(name, metadata[1], metadata[2])
        os.chmod(name, metadata[0] if metadata else 0o644)
        os.replace(name, dest)
    finally:
        Path(name).unlink(missing_ok=True)

def metadata(file):
    st = file.stat()
    return [stat.S_IMODE(st.st_mode), st.st_uid, st.st_gid]

def syntax(payload):
    version = subprocess.check_output(['node', '-p', 'process.versions.node'], text=True).strip()
    require(int(version.split('.')[0]) >= 22, 'Node.js 22 or later is required')
    count = 0
    for name, data in payload.items():
        if name.endswith(('.cjs', '.mjs', '.js')):
            mode = 'module' if name.endswith('.mjs') else 'commonjs'
            result = subprocess.run(['node', '--check', '--input-type='+mode], input=data, capture_output=True)
            require(result.returncode == 0, 'Syntax check failed for '+name+'\n'+result.stderr.decode(errors='replace'))
            count += 1
    print('Node.js '+version+' checked '+str(count)+' scripts')

def original_kit(data, expected):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = [n for n in archive.namelist() if not n.endswith('/') and not n.startswith('__MACOSX/')]
            sources = {n.rsplit('/', 1)[-1]: n for n in names}
            if len(sources) != len(names) or not set(expected).issubset(sources):
                return False
            for name, variants in expected.items():
                f = sources[name]
                if archive.getinfo(f).file_size > 2000000 or normalized(archive.read(f)) not in variants:
                    return False
            return True
    except (zipfile.BadZipFile, RuntimeError, ValueError):
        return False

def run():
    require(sys.version_info >= (3,9), 'Use Python 3.9 or later')
    with zipfile.ZipFile(sys.argv[0]) as archive:
        doc = json.loads(archive.read('release.json'))
        network = doc['name'] == 'Chirp-Party-Network'
        folder = 'files/' if network else ''
        payload = {name:archive.read(folder+name) for name in doc['files']}
        for name, data in payload.items():
            require(sha(data) == doc['files'][name], 'ZIP verification failed for '+name)
    args = argparse.ArgumentParser(prog='python3 '+Path(sys.argv[0]).name)
    args.add_argument('action', choices=['check','install','verify','rollback'])
    args.add_argument('--target', default='/opt/chirp' if network else './Chirp-Party-Kit')
    if network:
        args.add_argument('--live', action='store_true', help='Check chirp.service and restart after changes')
        args.add_argument('--port', type=int, default=4173)
    options = args.parse_args()
    target = Path(options.target).expanduser().absolute()
    require(not target.is_symlink(), 'Choose a real destination folder')
    target = target.resolve()
    require(target.parent != target, 'Choose a project folder')
    live = network and options.live
    if live:
        require(target == Path('/opt/chirp') and sys.platform.startswith('linux'), 'Use --live only on the Chirp VPS at /opt/chirp')
        require(0 < options.port <= 65535, 'Invalid service port')
    release = doc['name']+'-'+doc['version']
    kit_zip = 'lib/Chirp-Party-Kit.zip'
    if network:
        host = safe_path(target, 'lib/basket-bros-parties.js')
        if host.is_file() and b"require('./workshop-party.cjs').bind(" in host.read_bytes():
            require(safe_path(target,'lib/workshop-party.cjs').is_file(), 'Incomplete Workshop installation')
            sidebar = safe_path(target,'public/sidebar.js')
            visible = sidebar.is_file() and b"'/creator-program'" in sidebar.read_bytes()
            variant = doc['workshop']
            with zipfile.ZipFile(sys.argv[0]) as archive:
                for name,digest in variant['files'].items():
                    if name=='public/sidebar.js' and not visible:
                        continue
                    data = archive.read('workshop/'+name)
                    require(sha(data)==digest, 'Workshop variant verification failed for '+name)
                    payload[name]=data
                    doc['files'][name]=digest
                    doc['previous'][name]=variant['previous'][name]
            print('Workshop integration detected. Preserving creator games and sidebar settings.')
    targets = {name:safe_path(target, name) for name in payload}
    backup = (safe_path(target,'.chirp-updates/party-network-'+doc['version']) if network else safe_path(target.parent,'.'+target.name+'-backups/party-kit-'+doc['version']))
    receipt = safe_path(backup,'active.json')
    print(release+' · '+options.action+' · '+str(target))
    def get(path):
        connection = http.client.HTTPConnection('127.0.0.1',options.port,timeout=4)
        try:
            connection.request('GET',path)
            response = connection.getresponse()
            require(response.status==200, path+' returned HTTP '+str(response.status))
            return response.read(2000000)
        finally:
            connection.close()
    def health(expected=None):
        end = time.monotonic()+30
        while True:
            try:
                state = json.loads(get('/api/party-partners/version'))
                require(state.get('ready') is True, 'Party service is unavailable')
                if expected:
                    require(state.get('release')==expected,'Unexpected service release '+str(state.get('release')))
                if expected==doc['version']:
                    page = get('/partners/party-games')
                    require(b'data-chirp-sidebar' in page and b'data-chirp-local-nav' not in page and b'Party Kit 2.4.4' in page,'Guide verification failed')
                    routes = {'/partners/party-games/guide.js':'lib/party-guide.js','/partners/party-games/guide.css':'lib/party-guide.css','/partners/party-games.md':'lib/party-games.md','/sidebar.js':'public/sidebar.js','/party-admin.js':'public/party-admin.js','/Chirp-Party-Setup-2.4.4.html':'public/Chirp-Party-Setup-2.4.4.html','/Chirp-Party-Overlay-Example.zip':'public/Chirp-Party-Overlay-Example.zip'}
                    for route,name in routes.items():
                        require(sha(get(route))==doc['files'][name], 'Unexpected response from '+route)
                print('Local party service ready at release '+str(state['release']))
                return state['release']
            except (OSError, ValueError, http.client.HTTPException, RuntimeError, KeyError):
                if time.monotonic()>=end:
                    raise
                time.sleep(1)
    def restart(version):
        subprocess.run(['systemctl','restart','chirp.service'],check=True,timeout=90)
        subprocess.run(['systemctl','is-active','--quiet','chirp.service'],check=True,timeout=10)
        health(version)
    def inspect():
        require(not target.exists() or target.is_dir(),'Expected a project folder')
        if network:
            for name in ['server.js','lib/partners.js','lib/party-packs.cjs','lib/party-social.cjs','lib/basket-bros-parties.js','.party-r29/runtime/gate.cjs','.party-r29/solo-list.json','public/dashboard.html','public/sidebar.css','public/partners.css']:
                require((target/name).is_file(),'Missing Chirp component '+name)
        elif target.exists() and any(target.iterdir()):
            require(all((target/n).is_file() for n in ['game-host.cjs','game-worker.mjs','party-kit.cjs']), 'Use a clean folder or an existing full Party Kit')
        changes = {}
        for name, f in targets.items():
            require(not f.exists() or f.is_file(),'Expected a regular file at '+str(f))
            if not f.exists():
                require(not network or name not in doc['previous'], 'Missing installed file '+name)
                changes[name] = None
                continue
            data = f.read_bytes()
            if sha(data)==doc['files'][name]:
                continue
            ok = original_kit(data, doc['kitPrevious']) if name==kit_zip else normalized(data) in doc['previous'].get(name,[])
            require(ok, 'Unrecognized changes in '+name+'. No files replaced. Compare with the supplied source before merging.')
            changes[name] = sha(data)
        if changes:
            require(not receipt.exists(), 'A previous install has an active backup. Verify or roll back first.')
        return changes
    def verify():
        for name,f in targets.items():
            require(f.is_file() and sha(f.read_bytes())==doc['files'][name], 'Installed file differs or is missing: '+name)
        print('Verified all '+str(len(targets))+' installed files')
    def restore(manual):
        require(receipt.is_file(),'No active backup for this target and release')
        record = json.loads(receipt.read_bytes())
        require(record['target']==str(target) and record['files']==doc['files'],'Backup belongs to another installation')
        require(not record['live'] or live,'This backup was made with --live. Use --live to restore the service.')
        old = record['previous']
        depot = safe_path(backup,record['id'])
        buffers = {}
        for name, item in old.items():
            dest = targets[name]
            actual = sha(dest.read_bytes()) if dest.exists() else None
            prior = item['sha256'] if item else None
            require(actual in [prior,doc['files'][name]], 'Changed since installation. Restore manually from '+str(depot)+' for '+name)
            if item:
                buffers[name] = safe_path(depot,name).read_bytes()
                require(sha(buffers[name])==prior,'Backup integrity check failed for '+name)
        for name,item in reversed(list(old.items())):
            dest = targets[name]
            if item:
                write_file(dest,buffers[name],item['metadata'])
            else:
                dest.unlink(missing_ok=True)
        for name,item in old.items():
            dest = targets[name]
            require((dest.is_file() and sha(dest.read_bytes())==item['sha256']) if item else not dest.exists(), 'Rollback verification failed for '+name)
        if live and record['live']:
            restart(record['version'])
        if not record['existed'] and target.exists() and not any(target.iterdir()):
            target.rmdir()
        os.replace(receipt, depot/'restored.json')
        print(('Rolled back' if manual else 'Automatically restored')+' and verified previous files. Backup retained in '+str(depot))
    if options.action=='rollback':
        restore(True)
        return
    syntax(payload)
    if network:
        with zipfile.ZipFile(io.BytesIO(payload[kit_zip])) as kit:
            manifest = json.loads(kit.read('release.json'))
            require(manifest['version']==doc['version'] and manifest['name']=='Chirp-Party-Kit','Wrong embedded kit version')
            inner = {name:kit.read(name) for name in manifest['files']}
            require(all(sha(data)==manifest['files'][n] for n,data in inner.items()),'Invalid embedded kit')
            require(inner['README.md']==payload['lib/party-games.md'] and inner['party-origin.cjs']==payload['lib/party-origin.cjs'],'Kit and service differ')
            syntax(inner)
    if options.action=='verify':
        verify()
        if live:
            health(doc['version'])
        return
    changes = inspect()
    if live:
        subprocess.run(['systemctl','is-active','--quiet','chirp.service'],check=True,timeout=10)
        version = health()
    else:
        version = None
    print(str(len(changes))+' files to update')
    if options.action=='check':
        print('Check passed. No files changed.')
        return
    if not changes:
        verify()
        if live:
            health(doc['version'])
        print('Already installed. Previous backup kept.')
        return
    existed = target.exists()
    depot = backup/(time.strftime('%Y%m%dT%H%M%SZ',time.gmtime())+'-'+uuid.uuid4().hex[:10])
    depot.mkdir(parents=True,mode=0o700)
    previous = {}
    for name, before in changes.items():
        f = targets[name]
        if before:
            data = f.read_bytes()
            require(sha(data)==before,'File changed during check: '+name)
            write_file(depot/name,data)
            previous[name]={'sha256':before,'metadata':metadata(f)}
        else:
            require(not f.exists(),'File appeared during check: '+name)
            previous[name]=None
    state = {'target':str(target),'id':depot.name,'files':doc['files'],'previous':previous,'existed':existed,'live':live,'version':version}
    with receipt.open('x',encoding='utf-8') as handle:
        json.dump(state,handle,indent=2)
        handle.flush()
        os.fsync(handle.fileno())
    print('Backup saved in '+str(depot))
    try:
        for name, item in previous.items():
            dest = targets[name]
            before = sha(dest.read_bytes()) if dest.exists() else None
            require(before==changes[name],'File changed during installation: '+name)
            mode = item['metadata'] if item else metadata(target/'lib/party-network.cjs') if network else None
            write_file(dest,payload[name],mode)
        verify()
        if live:
            restart(doc['version'])
    except (Exception,KeyboardInterrupt):
        print('Install failed. Restoring the previous files.',file=sys.stderr)
        restore(False)
        raise
    print('Installed '+release)

if __name__=='__main__':
    try:
        run()
    except (Exception,KeyboardInterrupt) as exc:
        print('Stopped: '+str(exc),file=sys.stderr)
        sys.exit(1)
