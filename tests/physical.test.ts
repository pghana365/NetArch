import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS as settings, type Device, type Connection, type Floor, type Annotation, type Rack } from '../shared/types.ts';
import { buildEquipmentList, baselineLabel, lengthEdit, estimateLength } from '../shared/cabling.ts';
import { rackSummary, autoPlaceRack } from '../shared/racks.ts';
import { validate } from '../shared/validation.ts';
import { annotationS, rackS, connectionS } from '../server/schemas.ts';

const floor = (over: Partial<Floor> = {}): Floor => ({
  id: 'f1', projectId: 'p1', buildingId: 'b1', name: 'Ground', level: 0, file: null, previewName: null, widthPx: 1000, heightPx: 600, pxPerM: 10, scaleSource: 'calibrated', calibration: null,
  floorHeightM: 3.5, alignment: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 }, ...over,
});
  const mkDev = (id: string, type: Device['type'], productId: string | null, extra: Partial<Device> = {}): Device => ({
    id, projectId: 'p1', name: id, type, productId, manufacturer: '', model: '', sku: '', quantity: 1, quantitySource: 'calculated', floorId: 'f1', x: 0, y: 0, status: 'proposed', origin: 'manual', poePowered: false, powerDrawW: null, networkIds: [], notes: '', ...extra,
  });
const devices = [mkDev('a','switch',null), mkDev('b','switch',null,{x:100})];
const c: Connection = connectionS.parse({ id:'run',projectId:'p1',aDeviceId:'a',bDeviceId:'b',count:2,
  aPorts:[],bPorts:[],cableType:'cat6',cableTypeSource:'technician',cableRationale:'',mediaPref:null,
  lengthOverrideM:null,purpose:'uplink',status:'installed',notes:'' });
const tray: Annotation = annotationS.parse({id:'tray',projectId:'p1',floorId:'f1',kind:'tray',label:'T',capacity:1,
  points:[{x:0,y:0},{x:50,y:20},{x:100,y:0}]});
const estimate = (over:Partial<Connection>={}, paths:Annotation[]=[tray]) =>
  estimateLength({...c,...over},devices,[floor()],paths,{...settings,cableSlackFactor:1.1,dropHeightM:2,serviceLoopM:1});

it('uses calibrated polyline and separate allowances per cable',()=>{
  const result=estimate();
  expect(result.route.status).toBe('automatic');
  expect(result.parts?.horizontal).toBeCloseTo(Math.sqrt(116));
  expect(result.parts?.slack).toBeCloseTo(Math.sqrt(116)*0.1);
  expect(result.parts).toMatchObject({drops:4,loops:2,vertical:0});
  expect(result.totalM).toBeCloseTo(35.7);
  expect(estimate({},[]).route.status).toBe('approximate');
  expect(estimate({lengthOverrideM:9},[])).toMatchObject({totalM:18,parts:null,source:'technician'});
});

it('binds installed confirmation to manual geometry and port assignments',()=>{
  const manual={pathIds:['tray']};
  const route=estimate(manual).route;
  expect(route.status).toBe('manual');
  const signed={...manual,routeProof:route.signature};
  expect(estimate(signed).route.status).toBe('verified installed');
  expect(estimate({...signed,aPorts:[2]}).route.status).toBe('manual');
  expect(estimate(signed,[{...tray,points:tray.points.slice(1)}]).route.status).toBe('manual');
  expect(estimate(signed,[]).perCableM).toBeNull();
});

it('avoids restricted zones when possible and blocks forced crossings',()=>{
  const zone: Annotation={...tray,id:'block',kind:'restricted',points:[{x:45,y:-5},{x:55,y:-5},{x:55,y:5},{x:45,y:5}]};
  expect(estimate({},[zone,tray]).route.ids).toEqual(['tray']);
  expect(estimate({},[zone])).toMatchObject({perCableM:null,route:{conflict:true}});
});

it('requires continuous shafts and sums heights from the lower floors in either direction',()=>{
  const floors=[floor(),floor({id:'f2',level:1,floorHeightM:4}),floor({id:'f3',level:2,pxPerM:20})];
  const shafts:Annotation[]=floors.map(f=>({...tray,id:f.id,floorId:f.id,kind:'riser',shaft:'West',points:[{x:20,y:0}]}));
  const ends=[devices[0],{...devices[1],floorId:'f3'}];
  for(const link of [c,{...c,aDeviceId:'b',bDeviceId:'a'}]){
    expect(estimateLength(link,ends,floors,shafts,settings).parts).toMatchObject({vertical:7.5,horizontal:6});
    expect(estimateLength(link,ends,floors,[shafts[0],shafts[2]],settings).perCableM).toBeNull();
  }
});

const rack:Rack=rackS.parse({id:'rack',projectId:'p1',floorId:'f1',name:'rack',productId:null,totalU:3,
  widthMm:500,depthMm:500,clearanceMm:80,x:30,y:0,positionKnown:true,origin:'manual',
  items:[{deviceId:'a',uStart:1},{deviceId:'b',uStart:2,face:'rear'}]});
const mounted=devices.map(d=>({...d,customSpecs:{rackMountable:true,rackU:2,depthMm:450,widthMm:420,powerW:50}}));
it('counts occupied units once, detects opposite face collision and checks clearance',()=>{
  const sm=rackSummary(rack,mounted,new Map());
  expect(sm).toMatchObject({usedU:3,freeU:0,hasProblems:true,clearanceMm:50,powerW:100,weightKg:null});
  expect(autoPlaceRack({...rack,items:[]},mounted,new Map()).skipped).toHaveLength(2);
  expect(estimateLength(c,devices,[floor()],[],settings,{racks:[{...rack,items:rack.items.slice(0,1)}]}).parts?.horizontal).toBe(7);
});

it('validates capacity by cable count and reports missing, conflicting and unknown data',()=>{
  const results=validate({settings,budget:null,devices:mounted,connections:[{...c,pathIds:['tray']}],floors:[floor()],rooms:[],
    annotations:[tray],racks:[rack],requirements:[],catalog:[],surveys:[]});
  for(const [rule,status] of [['PH-PATH','fail'],['PH-RACK','fail'],['PH-RATING','unverified'],['PH-CLEARANCE','warning']])
    expect(results).toContainEqual(expect.objectContaining({rule,status}));
});

it('joins mapped tray and conduit endpoints and flags manual gaps',()=>{
  const left={...tray,points:[{x:0,y:0},{x:50,y:0}]};
  const right={...tray,id:'pipe',kind:'conduit' as const,points:[{x:100,y:0},{x:50,y:0}]};
  expect(estimate({},[left,right]).route.ids).toEqual(['tray','pipe']);
  const gap={...right,points:[{x:100,y:0},{x:60,y:0}]};
  expect(estimate({pathIds:['tray','pipe']},[left,gap]).route.status).toBe('approximate');
});

it('warns about room boundaries and leaves unscaled geometry unknown',()=>{
  const room={id:'eq',projectId:'p1',floorId:'f1',name:'Equipment room',roomType:'equipment' as const,
    geometry:{type:'rect' as const,x:-10,y:-10,w:40,h:40},constraints:{noInstall:false,notes:''},source:'technician' as const};
  const result=estimateLength(c,devices,[floor()],[],settings,{rooms:[room]});
  expect(result.assumptions.join(' ')).toContain('Confirm wall penetration');
  expect(estimateLength(c,devices,[floor({pxPerM:null})],[tray],settings).perCableM).toBeNull();
});

const source:Device={...devices[0],customSpecs:{poeBudgetW:25,portGroups:[{media:'copper',count:2,role:'access',poe:'at',speedMbps:1000}]}};
const powered:Device={...devices[1],type:'access-point',poePowered:true,customSpecs:{poeDrawW:10,poeRequires:'af'}};
const link:Connection={...c,count:1,aPorts:[1],bPorts:[1]};
const run=(ports:number[], peer=powered, cables=ports.length)=>validate({settings,budget:null,devices:[source,peer],
  connections:[{...link,count:cables,aPorts:ports}],floors:[floor()],rooms:[],annotations:[],racks:[],requirements:[],catalog:[],surveys:[]});

it('never passes PoE on duplicate, invalid or incomplete assignments',()=>{
  for (const ports of [[1,1],[3],[]]) {
    const rows=run(ports,powered,ports.length||1);
    expect(rows.some(r=>r.rule==='PW-BUDGET' && r.status==='pass')).toBe(false);
    expect(rows.some(r=>r.rule==='PW-STANDARD' && r.status==='unverified')).toBe(true);
  }
});
it('flags shortages, overloaded PoE, duplicate ports and mismatched uplinks',()=>{
  const rows=run([1,2,2],{...powered,customSpecs:{...powered.customSpecs,portGroups:[
    {media:'fiber',role:'uplink',count:1,speedMbps:10000,poe:'none'}]}});
  for(const rule of ['CN-DUP-PORT','CN-SHORTAGE','PW-BUDGET','CN-PEER-MEDIA'])
    expect(rows).toContainEqual(expect.objectContaining({rule,status:'fail'}));
});
it('keeps missing requirements, survey evidence and specifications explicit',()=>{
  const rows=validate({settings,budget:null,devices:[devices[0],powered],connections:[],floors:[floor()],rooms:[],
    annotations:[],racks:[],requirements:[],catalog:[],surveys:[]});
  for(const rule of ['OV-REQUIREMENTS','WF-NOSURVEY','HW-PRODUCT'])
    expect(rows).toContainEqual(expect.objectContaining({rule,status:'unverified'}));
  expect(rows).toContainEqual(expect.objectContaining({rule:'CN-DISCONNECTED',status:'fail'}));
});
it('checks infrastructure address demand and stale logical memberships before passing',()=>{
  const check=(networkIds:string[])=>validate({settings,budget:null,devices:[source,powered].map(d=>({...d,networkIds,quantity:3})),
    connections:[link],floors:[floor()],rooms:[],annotations:[],racks:[],requirements:[],catalog:[],surveys:[],
    networks:[{id:'mgmt',projectId:'p1',name:'Management',vlanId:99,subnet:'10.0.0.0/30',gateway:'10.0.0.1',origin:'technician',purpose:'',assumption:''}]});
  for (const ids of [['mgmt'],['removed']]) {
    expect(check(ids).some(x=>x.rule==='LG-NETWORK' && x.status==='pass')).toBe(false);
    expect(check(ids).some(x=>x.rule==='LG-NETWORK' && x.status==='fail')).toBe(true);
  }
});

it('fails rack overflow and keeps missing enclosure data unverified',()=>{
  const result=(r:Rack,items:Device[])=>validate({settings,budget:null,devices:items,connections:[],floors:[floor()],
    rooms:[],annotations:[],racks:[r],requirements:[],catalog:[],surveys:[]}).find(row=>row.rule==='PH-RACK');
  const single={...rack,items:rack.items.slice(0,1)};
  expect(result({...single,totalU:1},mounted)?.status).toBe('fail');
  expect(result(single,devices)?.status).toBe('unverified');
});

it('flags uncalibrated and unsurveyed floors even before equipment placement',()=>{
  const rows=validate({settings,budget:null,devices:[],connections:[],floors:[floor({pxPerM:null}),floor({id:'other'})],
    rooms:[],annotations:[],racks:[],requirements:[],catalog:[],surveys:[]});
  for (const rule of ['PH-SCALE','PH-ROOMS','PH-BASELINE','PH-NOPLAN'])
    expect(rows.some(r=>r.rule===rule && r.status!=='pass')).toBe(true);
});

it('does not infer field evidence from entered cable, rack or pathway values',()=>{
  const rows=validate({settings,budget:null,devices:mounted,connections:[{...link,lengthOverrideM:30,pathIds:[tray.id]}],
    floors:[floor()],rooms:[],annotations:[tray],racks:[{...rack,supplyW:300,maxKg:100}],requirements:[],catalog:[],surveys:[]});
  for (const rule of ['PH-LENGTH-REF','PH-PATH','PH-RATING'])
    expect(rows).toContainEqual(expect.objectContaining({rule,status:'unverified'}));
  expect(rows.some(r=>r.rule==='PH-RATING' && r.status==='pass')).toBe(false);
});

it('does not pass a powered link on unverified custom specifications alone',()=>{
  const rows=run([1]);
  expect(rows.some(x=>x.rule==='PW-BUDGET' && x.status==='pass')).toBe(false);
  expect(rows.some(x=>x.rule==='PW-STANDARD' && x.status==='unverified')).toBe(true);
});

it('keeps the first estimate across corrections, clearing and recalculation',()=>{
  const before=estimate();
  const entered={...c,...lengthEdit(c,20,before)};
  const cleared={...entered,...lengthEdit(entered,null,estimate(entered))};
  const revised={...cleared,...lengthEdit(cleared,30,estimate({},[]))};
  expect(revised.preOverrideM).toBe(before.perCableM);
  expect(baselineLabel(revised)).toContain('estimate minus entry -12.2 m');
  expect(estimate(revised).perCableM).toBe(30);
});

it('never reconstructs an absent or legacy baseline from later geometry',()=>{
  for (const original of [{...c,lengthOverrideM:10},c]) {
    const edited={...original,...lengthEdit(original,15,original.lengthOverrideM?estimate():null)};
    expect(edited.preOverrideM).toBeNull();
    expect(baselineLabel(edited)).toContain('unknown');
    expect(lengthEdit({...edited,lengthOverrideM:null},20,estimate())).not.toHaveProperty('preOverrideM');
  }
});

const audit=(items:Device[],links:Connection[],racks:Rack[]=[])=>validate({settings,budget:null,devices:items,
  connections:links,floors:[floor()],rooms:[],annotations:[],racks,requirements:[],catalog:[],surveys:[]});

it('rejects missing floors and floors owned by another project',()=>{
  for (const change of [{floorId:'gone'},{projectId:'other'}])
    expect(audit([{...source,...change}],[])).toContainEqual(expect.objectContaining({rule:'PH-REFERENCE',status:'fail'}));
});

it('excludes dangling hops and self-links from connectivity',()=>{
  const internet=mkDev('wan','internet',null);
  const results=audit([source,internet],[{...link,bDeviceId:'gone'},{...link,aDeviceId:'wan',bDeviceId:'gone'},
    {...link,bDeviceId:source.id}]);
  expect(results.map(r=>r.rule)).toEqual(expect.arrayContaining(['CN-SELF','CN-DISCONNECTED']));
});

it('rejects excess port assignments and counts both ends for power delivery',()=>{
  expect(audit([source,powered],[{...link,bPorts:[1,2]}])).toContainEqual(expect.objectContaining({rule:'CN-EXCESS',status:'fail'}));
});

it('rejects an individual device mounted twice even at distinct U positions',()=>{
  const single={...rack,items:rack.items.slice(0,1)};
  const results=audit(mounted,[],[single,{...single,id:'other',items:[{deviceId:'a',uStart:2}]}]);
  expect(results.filter(r=>r.rule==='PH-RACK' && r.status==='fail')).toHaveLength(2);
});

it('keeps distinct SKUs and custom overrides separate in the purchase list',()=>{
  const items=[{...source,sku:'a'},{...source,id:'b',sku:'b'},{...source,id:'c',sku:'b',customSpecs:{}}];
  expect(buildEquipmentList(items,new Map(),[],settings.currency)).toHaveLength(3);
});
it('counts AP units within grouped rows against controller capacity',()=>{
  const controller=mkDev('controller','controller',null,{customSpecs:{controllerFamily:'test',maxAps:1}});
  const group={...powered,quantity:2,customSpecs:{controllerFamily:'test'}};
  expect(audit([controller,group],[]).some(r=>r.rule==='HW-AP-LIMIT')).toBe(true);
});

it('requires renewed route confirmation after a plan or baseline change at identical scale',()=>{
  const signed={...c,pathIds:['tray'],routeProof:estimate({pathIds:['tray']}).route.signature};
  for (const f of [floor({previewName:'replacement.png'}),floor({calibration:{a:tray.points[0],b:tray.points[2],meters:10}})])
    expect(estimateLength(signed,devices,[f],[tray],settings).route.status).toBe('manual');
});

it('withholds a route pass when port assignments are incomplete',()=>{
  const manual={...c,notes:'test record',pathIds:['tray']};
  const signed={...manual,routeProof:estimate(manual).route.signature};
  const results=validate({settings,budget:null,devices,connections:[signed],floors:[floor()],rooms:[],
    annotations:[tray],racks:[],requirements:[],catalog:[],surveys:[]});
  expect(results.find(r=>r.rule==='PH-ROUTE')?.status).toBe('unverified');
});
