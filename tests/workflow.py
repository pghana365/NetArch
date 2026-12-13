"""Run after npm run build with Playwright, Pillow, Chromium and pdftotext installed."""
import csv, io, os, re, socket, subprocess, tempfile, time
from collections import Counter
from contextlib import contextmanager
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

@contextmanager
def server(data):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    proc = subprocess.Popen(['node','--import','tsx','server/index.ts'],
                            env=dict(env, DATA_DIR=str(data), PORT=str(port)))
    try:
        for _ in range(80):
            try:
                if api.get(base+'/api/projects').ok:
                    break
            except Exception:
                time.sleep(.1)
        else:
            raise RuntimeError('API startup')
        yield base
    finally:
        proc.terminate()
        proc.wait()

def setup(base):
    project = api.post(base+'/api/projects', data={'name':'Workflow 6','building':{'floorCount':2}}).json()
    pid = project['project']['id']
    path = '/api/projects/'+pid
    url = base+path
    rooms, paths = [], []
    for level in range(2):
        image = Image.new('RGB',(800,500),'white')
        draw = ImageDraw.Draw(image)
        draw.rectangle((20,20,780,480),outline='black')
        draw.line((180,20,180,480),fill='black')
        draw.text((30,30),f'Level {level}',fill='black')
        buf = io.BytesIO()
        image.save(buf,'PNG')
        f = api.post(url+'/floors', multipart={'name':f'Level {level}','level':str(level),
            'file':dict(name=f'plan{level}.png',mimeType='image/png',buffer=buf.getvalue())}).json()
        assert api.patch(base+'/api/floors/'+f['id'],data=dict(pxPerM=25,scaleSource='calibrated',
            calibration=dict(reference=f'CAL-TEST-{level}',a=dict(x=0,y=0),b=dict(x=250,y=0),meters=10))).ok
        common = dict(projectId=pid,floorId=f['id'])
        for kind,x,width in [('equipment',20,160),('office',180,600)]:
            rooms.append(dict(**common,id=kind+str(level),name=kind,roomType=kind,
                geometry=dict(type='rect',x=x,y=20,w=width,h=460),
                constraints=dict(noInstall=False,notes=''),source='technician'))
        for kind,points in [('riser',[(110,150)]),('tray',[(100,200),(540,200)]),
                            ('restricted',[(680,410),(780,410),(780,480),(680,480)])]:
            paths.append(dict(**common,id=kind+str(level),kind=kind,label=kind+str(level),
                reference='PATH-TEST',shaft='W',capacity=80,points=[dict(x=x,y=y) for x,y in points]))
    values={'endpoints.desktop':40,'endpoints.ip-camera':6,'endpoint.ip-camera.poeW':10,
            'endpoints.wireless-clients':60,'tech.wifi-coverage':True,'tech.guest-network':True,
            'tech.segmentation':True,'tech.poe':True,'tech.internet-mbps':500}
    reqs=[dict(id=k,projectId=pid,key=k,description=k,value=v,priority='mandatory',
               quantityKind='fixed',source='technician',status='accepted',floorId=None) for k,v in values.items()]
    for name,rows in [('rooms',rooms),('annotations',paths),('requirements',reqs)]:
        res=api.put(url+'/collections/'+name,data=rows)
        assert res.ok,res.text()
    return path

def inspect(page):
    page.wait_for_timeout(100)
    assert page.locator('main, h2, canvas, svg').count(),page.locator('body').inner_text()[:300]
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),page.url

def exercise(base,path):
    url=base+path
    p=browser.new_page(viewport=dict(width=1440,height=900))
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(4000)
    p.goto(base)
    def click(name):
        p.get_by_text(name,exact=name!='Validation').first.click()
    click('Workflow 6')
    for name in ['Setup & assumptions','Requirements','Floor plans','Wi-Fi survey','Catalog & recommend','Network design']:
        click(name)
        inspect(p)
    click('Generate design')
    p.get_by_text('All changes saved',exact=True).wait_for()
    for name in ['Topology','Floor map','Equipment & cost','Connections','Ports & PoE','Racks','Logical networks','Validation','Documentation']:
        click(name)
        inspect(p)
        if name=='Floor map':
            assert p.locator('[data-device-label]').evaluate_all("""nodes => {
                const boxes = nodes.map(n=>n.getBoundingClientRect());
                return boxes.length>5 && boxes.every((a,i)=>boxes.slice(i+1).every(b=>
                    a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top));
            }""")
    b=api.get(url).json()
    print('Design',[(d['name'],d['quantity']) for d in b['devices']])
    print('Networks',[(n['name'],n['subnet']) for n in b['networks']])
    print('Racks',[(r['name'],len(r['items'])) for r in b['racks']])
    for kind,count in [('desktop',40),('ip-camera',6)]:
        assert sum(d['quantity'] for d in b['devices'] if d.get('endpointKind')==kind)==count
    ids={d['id']:d for d in b['devices']}
    assert all(set(d['networkIds']) <= {n['id'] for n in b['networks']} for d in ids.values())
    assert any(n['name']=='Guest Wi-Fi' and n['vlanId']==20 for n in b['networks'])
    assert len(b['racks'])==2 and all(i['deviceId'] in ids for r in b['racks'] for i in r['items'])
    assert all(d['productId'] for d in ids.values() if d['type'] not in ('internet','endpoint'))
    catalog={item['id']:item for item in api.get(base+'/api/catalog').json()}
    for r in b['racks']:
        occupied=set()
        for item in r['items']:
            height=catalog[ids[item['deviceId']]['productId']]['specs']['rackU']
            for u in range(item['uStart'],item['uStart']+height):
                assert 0<u<=r['totalU'] and u not in occupied
                occupied.add(u)
    used=set()
    for c in b['connections']:
        for side in ['a','b']:
            assert c[side+'DeviceId'] in ids and len(c[side+'Ports'])==c['count']
            for port in c[side+'Ports']:
                key=(c[side+'DeviceId'],port)
                product=ids[key[0]]['productId']
                if product:
                    groups=catalog[product]['specs']['portGroups']
                    assert 1<=port<=sum(group['count'] for group in groups)
                assert key not in used
                used.add(key)
    click('Network design')
    click('Connections')
    lengths=p.locator('tbody tr input[type=number]')
    # Hold a real request in flight and probe the navigation guard without unloading.
    guard=[]
    def outage(route):
        guard.append(p.evaluate("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))"))
        route.fulfill(status=503,json={'error':'isolated outage'})
    p.route('**/collections/connections',outage,times=1)
    lengths.nth(1).fill('22')
    p.get_by_text('Save failed',exact=True).wait_for()
    guarded=guard[0]
    print('In-flight save guarded',guarded)
    assert api.get(url).json()['connections'][1]['lengthOverrideM'] is None
    p.locator('tbody tr details summary').nth(1).click()
    evidence=p.locator('tbody tr details textarea').nth(1)
    evidence.fill('OLD-TEST-REF')
    evidence.fill('FIELD-TEST-REF')
    lengths.nth(1).fill('24')
    lengths.nth(1).fill('26')
    click('Documentation')
    with p.expect_download() as dl:
        p.get_by_text('Download',exact=True).nth(2).click()
    b=api.get(url).json()
    assert b['connections'][1]['lengthOverrideM']==26
    p.reload()
    click('Network design')
    click('Connections')
    assert lengths.nth(1).input_value()=='26'
    def report(name):
        r=api.get(url+'/reports/'+name)
        assert r.ok
        return r.body()
    exports={k:list(csv.reader(io.StringIO(report(k+'.csv').decode('utf-8-sig'))))[1:]
             for k in ['validation','equipment','cables','racks','ports','cost','networks','evidence']}
    register=str(exports['evidence'])
    assert all(x in register for x in ['CAL-TEST-0','PATH-TEST','FIELD-TEST-REF','plan1.png'])
    assert 'OLD-TEST-REF' not in register
    assert Path(dl.value.path()).read_bytes()==report('cables.csv')
    schedule={row[0]:row for row in exports['cables']}
    assert len(schedule)==sum(c['count'] for c in b['connections'])==len(exports['cables'])
    for c in b['connections']:
        for i in range(c['count']):
            row=schedule[f"C-{c['id']}-{i+1}"]
            for side,col in [('a',1),('b',3)]:
                assert row[col]==ids[c[side+'DeviceId']]['name']
                assert row[col+1].lstrip('SFP+WAN')==str(c[side+'Ports'][i])
    assert exports['cables'][1][7:9]==['26','technician']
    assert len(exports['racks'])==sum(len(r['items']) for r in b['racks'])
    assert len(exports['networks'])==len(b['networks'])
    assert any('lower bound' in str(row) for row in exports['cost'])
    pdf=subprocess.check_output(['pdftotext','-layout','-','-'],input=report('report.pdf')).decode()
    for field in ['Pilot evidence','FIELD-TEST-REF','CAL-TEST-0','Workflow 6','Guest Wi-Fi','Cameras-01','Switch-02','26','82']:
        assert field in pdf,field
    print('Export rows', {k:len(v) for k,v in exports.items()})
    for device in ids.values():
        if not device['productId']:
            continue
        item=catalog[device['productId']]
        assert any(row[3]==item['model'] for row in exports['equipment'])
        assert any(item['model'] in row[1] and row[4]=='n/a' for row in exports['cost'])
        if device['type']=='switch' and device['role']=='access':
            watts=0
            for c in b['connections']:
                if c['aDeviceId']==device['id']:
                    peer=ids[c['bDeviceId']]
                    if peer['poePowered']:
                        draw=peer['powerDrawW'] or catalog[peer['productId']]['specs']['poeDrawW']
                        watts+=c['count']*draw
            budget=item['specs']['poeBudgetW']
            assert watts==82 and budget==740
            assert re.search(rf"{device['name']}\s+{budget}\s+{watts}\s+{budget-watts}\s+7",pdf)
    print('Validation',Counter(row[0] for row in exports['validation']))
    print('Routes',Counter(row[9] for row in exports['cables']))
    assert any('riser0' in row[18] and 'riser1' in row[18] and row[14]=='3.5' for row in exports['cables'])
    assert guarded
    # Delete a populated network, verify both collections, then restore the fixture for backup.
    click('Logical networks')
    p.locator('tbody tr').first.locator('button.danger').click()
    p.get_by_text('All changes saved',exact=True).wait_for()
    changed=api.get(url).json()
    removed=b['networks'][0]['id']
    assert all(removed not in d['networkIds'] for d in changed['devices'])
    assert all(n['id']!=removed for n in changed['networks'])
    assert b'LG-NETWORK,Missing logical network' not in report('validation.csv')
    p.close()
    for key in ['networks','devices']:
        assert api.put(url+'/collections/'+key,data=b[key]).ok
    b=api.get(url).json()
    assert not errors,errors
    return b,p

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as w:
    root=Path(tmp)
    env=dict(os.environ,DATA_DIR=str(root/'active'),BACKUP_DIR=str(root/'snapshots'))
    api=w.request.new_context()
    browser=w.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    with server(root/'active') as base:
        path=setup(base)
        bundle,page=exercise(base,path)
        for args in [['create'],['restore']]:
            if args[0]=='restore':
                args.append(next((root/'snapshots').glob('snapshot-*')).name)
            subprocess.run(['python3','scripts/backup.py',*args],env=env,check=True)
    with server(next(root.glob('active.preview-*'))) as restored:
        assert api.get(restored+path).json()==bundle
        assert 'FIELD-TEST-REF' in api.get(restored+path+'/reports/evidence.csv').text()
        assert api.get(restored+path+'/reports/report.pdf').ok
        print('Restored bundle matches')
    browser.close()
