import type { Annotation, Connection, Device, Floor, Pt, Rack, Room } from './types.ts';
import { dist, pointInPolygon, polylineLength } from './geometry.ts';

export interface Site { rooms?: Room[]; racks?: Rack[] }
type Leg = { floorId: string; points: Pt[] };
export interface Route {
  status: 'missing' | 'approximate' | 'automatic' | 'manual' | 'verified installed';
  legs: Leg[]; ids: string[]; horizontal: number | null; vertical: number | null;
  notes: string[]; conflict: boolean; signature?: string;
}

function intersects(a: Pt, b: Pt, c: Pt, d: Pt) {
  const cross = (p: Pt, q: Pt, r: Pt) => (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  return Math.max(a.x,b.x)>=Math.min(c.x,d.x) && Math.max(c.x,d.x)>=Math.min(a.x,b.x)
    && Math.max(a.y,b.y)>=Math.min(c.y,d.y) && Math.max(c.y,d.y)>=Math.min(a.y,b.y)
    && cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
}

function obstacles(f: Floor, annotations: Annotation[], rooms: Room[]) {
  const zones = annotations.filter(a => a.kind === 'restricted' && a.floorId === f.id)
    .map(a => ({ points: a.points, blocked: true, label: a.label || 'restricted area' }));
  for (const r of rooms.filter(r => r.floorId === f.id)) {
    const {x,y,w,h} = r.geometry;
    zones.push({ points: [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}], blocked: r.constraints.noInstall, label: r.name });
  }
  return (points: Pt[]) => zones.filter(z => z.points.length >= 3 &&
    (z.blocked && pointInPolygon(points[0],z.points) || points.slice(1).some((b,i) =>
      z.points.some((p,j) => intersects(points[i],b,p,z.points[(j+1)%z.points.length])))));
}

// Whole drawn polylines, in either direction. Unmapped tails use orthogonal bends.
function leg(f: Floor, from: Pt, to: Pt, anns: Annotation[], rooms: Room[], manual?: Annotation[]) {
  const hits = obstacles(f,anns,rooms);
  const bends = (a: Pt,b: Pt) => [[a,{x:a.x,y:b.y},b],[a,{x:b.x,y:a.y},b]]
    .sort((x,y) => penalty(x)-penalty(y))[0];
  const penalty = (ps: Pt[]) => hits(ps).reduce((n,z) => n+(z.blocked?1e9:1e6),0);
  const candidates: {points: Pt[]; paths: Annotation[]; gap: number; score: number}[] = [];
  function consider(paths: Annotation[], reverse: boolean) {
    let points = [from], gap = 0;
    for (const [i,path] of paths.entries()) {
      const start = points.at(-1)!;
      const ps = [...path.points];
      if (i ? dist(start,ps[0])>dist(start,ps.at(-1)!) : reverse) ps.reverse();
      if (i) gap += dist(start,ps[0]);
      points = [...points,...bends(start,ps[0]).slice(1),...ps.slice(1)];
    }
    const tail = bends(points.at(-1)!,to);
    points.push(...tail.slice(1));
    const length = polylineLength(points);
    const drawn = paths.reduce((n,p) => n+polylineLength(p.points),0);
    candidates.push({points,paths,gap,score: penalty(points)+length-0.35*drawn+gap});
  }
  if (manual?.length) { consider(manual,false); consider(manual,true); }
  else {
    consider([],false);
    const paths = anns.filter(p => p.floorId===f.id && ['tray','conduit','existing-route'].includes(p.kind) && polylineLength(p.points)>0);
    // Extend only at explicit shared endpoints. Never connect a crossing or bridge a gap silently.
    const joints = new Map<string,Annotation[]>();
    const key = (p:Pt) => p.x+','+p.y;
    for (const p of paths) for (const end of [p.points[0],p.points.at(-1)!]) {
      if (!joints.has(key(end))) joints.set(key(end),[]);
      joints.get(key(end))!.push(p);
    }
    for (const p of paths) for (const reverse of [true,false]) {
      let chain=[p], end=reverse?p.points[0]:p.points.at(-1)!;
      consider(chain,reverse);
      while (chain.length<8) {
        const next = joints.get(key(end))!.filter(x=>!chain.includes(x));
        if (next.length!==1) break;
        const path=next[0];
        chain=[...chain,path];
        end=dist(end,path.points[0])===0?path.points.at(-1)!:path.points[0];
        consider(chain,reverse);
      }
    }
  }
  const best = candidates.sort((a,b)=>a.score-b.score)[0];
  return {...best, zones:hits(best.points)};
}

export function routeCable(c: Connection, devices: Device[], floors: Floor[], anns: Annotation[], site: Site = {}): Route {
  const r: Route = {status:'missing',legs:[],ids:[],horizontal:null,vertical:null,notes:[],conflict:false};
  const missing = (why:string) => { r.notes.push(why); return r; };
  const endpoint = (id:string) => {
    const d = devices.find(x=>x.id===id);
    if (!d || d.type==='internet') return;
    const rack = site.racks?.find(x=>x.items.some(i=>i.deviceId===id));
    if (rack && rack.floorId!==d.floorId) return;
    if (rack?.positionKnown || rack?.origin==='generated') {
      r.notes.push('Rack anchor used for '+rack.name+'.');
      return rack;
    }
    if (rack) r.notes.push('Rack position unknown. Using device position.');
    return d;
  };
  const a=endpoint(c.aDeviceId), b=endpoint(c.bDeviceId);
  const fa=floors.find(f=>f.id===a?.floorId), fb=floors.find(f=>f.id===b?.floorId);
  if (!a || !b || !fa || !fb) return missing('Missing placement, rack floor mismatch or provider link.');
  const selected: Annotation[]=[];
  for (const id of c.pathIds ?? []) {
    const p=anns.find(x=>x.id===id);
    if (!p || ![fa.id,fb.id].includes(p.floorId) || !['tray','conduit','existing-route'].includes(p.kind) || !(polylineLength(p.points)>0))
      return missing('Missing or invalid manual pathway.');
    selected.push(p);
  }
  let approximate=false;
  const add = (floor:Floor,start:Pt,end:Pt) => {
    const l=leg(floor,start,end,anns,site.rooms??[],selected.filter(p=>p.floorId===floor.id));
    r.legs.push({floorId:floor.id,points:l.points.map(({x,y})=>({x,y}))});
    r.ids.push(...l.paths.map(p=>p.id));
    if (!l.paths.length && dist(start,end)>0) approximate=true;
    if (l.gap>0) { approximate=true; r.notes.push('Gap between manual pathways. Orthogonal connector assumed.'); }
    for (const z of l.zones) {
      if (z.blocked) r.conflict=true;
      r.notes.push((z.blocked?'Restricted area conflict: ':'Confirm wall penetration: ')+z.label);
    }
  };
  r.vertical=0;
  if (fa===fb) add(fa,a,b);
  else {
    const levels=floors.filter(f=>f.level>=Math.min(fa.level,fb.level)&&f.level<=Math.max(fa.level,fb.level)).sort((x,y)=>x.level-y.level);
    if (fa.level===fb.level || levels.some((f,i)=>i && f.level!==levels[i-1].level+1))
      return missing('Missing or ambiguous intermediate floor levels.');
    const shafts=anns.filter(p=>p.kind==='riser' && p.shaft?.trim() && p.points.length===1);
    const chains=[...new Set(shafts.map(p=>p.shaft))].filter(k=>!c.shaft || k===c.shaft)
      .map(k=>levels.map(f=>shafts.filter(p=>p.floorId===f.id && p.shaft===k)))
      .filter(groups=>groups.every(g=>g.length===1)).map(groups=>groups.map(g=>g[0]));
    const at=(chain:Annotation[],f:Floor)=>chain.find(p=>p.floorId===f.id)!.points[0];
    const score=(chain:Annotation[])=>dist(a,at(chain,fa))/(fa.pxPerM||1)+dist(b,at(chain,fb))/(fb.pxPerM||1);
    const chain=chains.sort((x,y)=>score(x)-score(y))[0];
    if (!chain) return missing('No unique continuous shaft ID on every traversed level.');
    for (const f of levels.slice(1,-1)) {
      const point = at(chain,f);
      if (obstacles(f,anns,site.rooms??[])([point,point]).some(z=>z.blocked)) {
        r.conflict=true;
        r.notes.push('Restricted shaft location on '+f.name+'.');
      }
    }
    r.ids.push(...chain.map(p=>p.id));
    r.vertical=levels.slice(0,-1).reduce((n,f)=>n+f.floorHeightM,0);
    r.notes.push('Shaft '+chain[0].shaft+' uses lower-floor heights. Confirm slab openings.');
    add(fa,a,at(chain,fa)); add(fb,at(chain,fb),b);
  }
  r.status=approximate || !r.ids.length ? 'approximate' : selected.length || c.shaft ? 'manual':'automatic';
  if (!fa.pxPerM || !fb.pxPerM) return missing('Calibrate both endpoint floors.');
  r.horizontal=r.legs.reduce((n,l)=>n+polylineLength(l.points)/(l.floorId===fa.id?fa.pxPerM!:fb.pxPerM!),0);
  if (r.status==='approximate') r.notes.push('Incomplete mapped route. Check geometric estimate on site.');
  else if (!r.conflict && c.status==='installed' && selected.length && !r.notes.some(n=>n.includes('position unknown'))) {
    // Bind technician confirmation to the geometry, assignments and scale.
    const plans = [...new Set([fa,fb])].map(f=>[f.id,f.previewName,f.pxPerM,f.calibration,
      f.alignment.x,f.alignment.y,f.alignment.scale,f.alignment.rotationDeg]);
    r.signature=JSON.stringify([plans,c.aDeviceId,c.bDeviceId,c.count,c.aPorts,c.bPorts,c.cableType,r.ids,r.legs,r.horizontal,r.vertical,r.notes,anns.filter(p=>r.ids.includes(p.id)).map(p=>[p.id,p.points])]);
    if (c.routeProof===r.signature) r.status='verified installed';
    else if (c.routeProof) r.notes.push('Prior confirmation does not establish this plan and route. Recheck on site.');
  }
  if (r.status!=='verified installed') r.notes.push('Orthogonal tails assumed. Verify access, walls and ceiling on site.');
  return r;
}
