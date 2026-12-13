"""Run after npm run build with Playwright, Pillow, Chromium and Poppler utilities installed."""
import base64, csv, io, json, os, re, socket, subprocess, tempfile, time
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
        # Exercise check storage using only the existing test calibration fixture.
        endpoint=base+'/api/floors/'+f['id']
        cal=api.get(url).json()['floors'][level]['calibration']
        check=dict(cal,method='Regression fixture',reference='CHECK-TEST',measuredOn=time.strftime('%Y-%m-%d',time.gmtime()))
        assert api.patch(endpoint,data=dict(dimensionCheck=check)).status==400
        check['b']=dict(x=0,y=cal['b']['x']//2)
        assert api.patch(endpoint,data=dict(dimensionCheck=check)).ok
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
        if name=='Floor plans':
            click('Set scale / check')
            image=p.locator('.canvaswrap svg image').first.bounding_box()
            for x in (0.3,0.6):
                p.mouse.click(image['x']+x*image['width'],image['y']+image['height']/2)
            panel=p.locator('aside.inspector')
            panel.locator('input[maxlength="120"]').fill('Regression fixture')
            panel.locator('input[type=date]').fill(time.strftime('%Y-%m-%d',time.gmtime()))
            panel.locator('input[maxlength="240"]').fill('UI-CHECK')
            span=panel.get_by_label('Span in metres')
            meters=api.get(url).json()['floors'][0]['calibration']['meters']
            span.fill(str(meters))
            span.fill('-1')
            assert panel.get_by_text('Save check').is_disabled()
            span.fill(str(meters))
            click('Save check')
            panel.get_by_text('UI-CHECK',exact=False).wait_for()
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
    with p.expect_download() as proposal:
        click('Save pilot record (JSON)')
    original=json.loads(proposal.value.path().read_text())
    assert original['lastGeneration']['calculations']
    assert original['project']['devices']==b['devices']
    for f in original['project']['floors']:
        key=f['file']['storedName']
        assert base64.b64decode(original['originals'][key].split(',')[1])==api.get(base+'/files/'+key).body()
        assert f['checks'][0]['reference']=='CHECK-TEST' and f['calibration']['reference'].startswith('CAL-TEST')
    assert original['selectedProducts']
    # A separate editor changes a catalog label while Documentation is already open.
    selected=original['selectedProducts'][0]
    product_url=base+'/api/catalog/'+selected['id']
    renamed=dict(selected,model=selected['model']+'-EDIT')
    assert api.put(product_url,data=renamed).ok
    with p.expect_download() as edited:
        click('Save pilot record (JSON)')
    updated=json.loads(edited.value.path().read_text())
    assert renamed['model'] in api.get(url+'/reports/equipment.csv').text()
    assert renamed['model'] in [p['model'] for p in updated['selectedProducts']]
    assert api.put(product_url,data=selected).ok
    initial=original['cables']['rows'][1][7]
    assert isinstance(initial,(int,float))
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
    assert b['connections'][1]['preOverrideM']==initial
    assert original['project']['connections'][1]['lengthOverrideM'] is None
    p.reload()
    click('Floor plans')
    p.locator('aside.inspector').get_by_text('UI-CHECK',exact=False).wait_for()
    assert 'CAL-TEST' in p.locator('aside.inspector').inner_text()
    click('Network design')
    click('Connections')
    assert lengths.nth(1).input_value()=='26'
    def report(name):
        r=api.get(url+'/reports/'+name)
        assert r.ok
        return r.body()
    exports={k:list(csv.reader(io.StringIO(report(k+'.csv').decode('utf-8-sig'))))[1:]
             for k in ['validation','equipment','cables','racks','ports','cost','networks','evidence']}
    click('Documentation')
    with p.expect_download() as current:
        click('Save pilot record (JSON)')
    saved=json.loads(current.value.path().read_text())
    assert saved['project']==b
    assert saved['cables']['rows'][1][7]==26 and original['cables']['rows'][1][7]==initial
    def cells(rows):
        return [[str(v) for v in row] for row in rows]
    assert cells(saved['cables']['rows'])==exports['cables']
    assert cells(saved['evidence']['rows'])==exports['evidence']
    assert [[v['status'].upper(),v['category'],v['rule'],v['title'],v['description'],v['recommendation']]
            for v in saved['validation']]==exports['validation']
    assert sum(int(row[5]) for row in exports['equipment'])==sum(d['quantity'] for d in b['devices']
        if d['type']!='internet' and d['status'] not in ('existing','reuse'))+len(b['racks'])
    assert float(next(row[4] for row in exports['cost'] if 'lower bound' in row[1]))==round(saved['costs']['grandTotalKnown'],2)
    assert [row[:4] for row in exports['networks']]==[[n['name'],str(n['vlanId']),n['subnet'],n['gateway']] for n in b['networks']]
    assert sorted((row[0],row[3]) for row in exports['racks'])==sorted((r['name'],ids[i['deviceId']]['name']) for r in b['racks'] for i in r['items'])
    peers={}
    for c in b['connections']:
        for side,other in [('a','b'),('b','a')]:
            d=ids[c[side+'DeviceId']]
            if d['type'] in ('switch','router','firewall'):
                for i,port in enumerate(c[side+'Ports']):
                    peers[d['name'],port]=(ids[c[other+'DeviceId']]['name'],str(c[other+'Ports'][i]))
    assert {(row[0],int(row[1].lstrip('SFP+WAN'))):(row[6],row[7]) for row in exports['ports'] if row[6]!='(free)'}==peers
    register=str(exports['evidence'])
    assert all(x in register for x in ['CAL-TEST-0','PATH-TEST','FIELD-TEST-REF','plan1.png'])
    assert 'UI-CHECK' in register and 'Calculated minus independent -5 m' in register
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
    assert 'Pre-override estimate' in exports['cables'][1][-1]
    assert 'estimate minus entry' in exports['cables'][1][-1]
    assert exports['cables'][1][7:9]==['26','technician']
    assert len(exports['racks'])==sum(len(r['items']) for r in b['racks'])
    assert len(exports['networks'])==len(b['networks'])
    assert any('lower bound' in str(row) for row in exports['cost'])
    pdf=subprocess.check_output(['pdftotext','-layout','-','-'],input=report('report.pdf')).decode()
    pdf_path=root/'report.pdf'
    pdf_path.write_bytes(report('report.pdf'))
    subprocess.run(['pdfdetach','-saveall',str(pdf_path)],cwd=root,check=True)
    for f in b['floors']:
        key=f['file']['storedName']
        assert (root/key).read_bytes()==api.get(base+'/files/'+key).body()
    for field in ['CHECK-TEST','Pilot evidence','FIELD-TEST-REF','CAL-TEST-0','Workflow 6','Guest Wi-Fi','Cameras-01','Switch-02','26','82']:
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
    click('Network design')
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
    floor=b['floors'][0]
    endpoint=base+'/api/floors/'+floor['id']
    rooms=b['rooms']
    assert api.put(url+'/collections/rooms',data=[]).ok
    assert api.put(url+'/collections/rooms',data=rooms).ok
    assert api.patch(endpoint,data=dict(calibration=None)).ok
    source=floor['file']
    raw=api.get(base+'/files/'+source['storedName']).body()
    assert api.post(endpoint+'/plan', multipart={'file':dict(name=source['originalName'],mimeType=source['mime'],buffer=raw)}).ok
    b=api.get(url).json()
    revised=b['floors'][0]
    assert revised['pxPerM'] is None and not revised['checks']
    assert revised['history'][-2]['checks']==floor['checks']
    assert revised['history'][-2]['rooms']==[r for r in rooms if r['floorId']==floor['id']]
    assert source['storedName'].encode() in report('evidence.csv')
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
        key=bundle['floors'][0]['history'][-1]['file']['storedName']
        assert api.get(restored+'/files/'+key).body()==(root/key).read_bytes()
        print('Restored bundle matches')
    browser.close()
