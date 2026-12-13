import { planFiles } from '../shared/planEvidence.ts';
import { routeCable } from '../shared/routing.ts';
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_DIR } from './db.ts';
import { costTable, equipmentTable, racksTable, validationTable, type ReportModel, type Table } from '../shared/report.ts';
import { floorBounds, round } from '../shared/geometry.ts';
import { CABLE_LABEL } from '../shared/cabling.ts';

const COLORS: Record<string, string> = { router: '#b45309', firewall: '#b91c1c', switch: '#1d4ed8', 'access-point': '#0f766e', server: '#6d28d9', endpoint: '#475569', 'patch-panel': '#64748b', internet: '#0369a1' };
const STATUS_COLOR: Record<string, string> = { PASS: '#15803d', WARNING: '#b45309', FAIL: '#b91c1c', UNVERIFIED: '#475569' };

export function renderPdf(m: ReportModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: `${m.bundle.project.name} — Network design report`, Producer: 'NetArch' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 72, H = doc.page.height - 72;
    const p = m.bundle.project;

    const h1 = (t: string) => { doc.addPage(); doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a').text(t, 36, 36); doc.moveTo(36, doc.y + 2).lineTo(36 + W, doc.y + 2).strokeColor('#94a3b8').lineWidth(0.7).stroke(); doc.moveDown(0.6); };
    const para = (t: string, size = 8.5, color = '#334155') => { doc.font('Helvetica').fontSize(size).fillColor(color).text(t, 36, doc.y, { width: W }); doc.moveDown(0.3); };
    const banner = (t: string) => { const y = doc.y; doc.rect(36, y, W, 18).fill('#fef3c7'); doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(8).text(t, 42, y + 5, { width: W - 12 }); doc.y = y + 24; };

    function table(t: Table, weights?: number[]) {
      const cols = t.columns.length;
      const w = weights ?? new Array(cols).fill(1);
      const tot = w.reduce((a, b) => a + b, 0);
      const widths = w.map((x) => (x / tot) * W);
      const fs = 7;
      // PDFKit's built-in Helvetica cannot encode Unicode arrows.
      const cellText = (value: string | number) => String(value).replaceAll('↔', '<->').replaceAll('→', '->');
      const drawRow = (cells: (string | number)[], head: boolean, statusCol = -1) => {
        doc.font(head ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs);
        const hs = cells.map((c, i) => doc.heightOfString(cellText(c), { width: widths[i] - 6 }));
        const rh = Math.max(...hs) + 6;
        if (doc.y + rh > doc.page.height - 40) { doc.addPage(); doc.y = 36; drawRow(t.columns, true); }
        const y = doc.y;
        if (head) doc.rect(36, y, W, rh).fill('#e2e8f0');
        let x = 36;
        cells.forEach((c, i) => {
          const s = cellText(c);
          doc.fillColor(head ? '#0f172a' : i === statusCol ? STATUS_COLOR[s] ?? '#0f172a' : '#1e293b').font(head || i === statusCol ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs).text(s, x + 3, y + 3, { width: widths[i] - 6, lineBreak: true });
          x += widths[i];
        });
        doc.moveTo(36, y + rh).lineTo(36 + W, y + rh).strokeColor('#cbd5e1').lineWidth(0.4).stroke();
        doc.y = y + rh;
      };
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text(t.title, 36, doc.y, { width: W });
      doc.moveDown(0.3);
      if (t.note) para(t.note, 7.5, '#64748b');
      drawRow(t.columns, true);
      if (!t.rows.length) para('(none)', 8, '#64748b');
      const sc = t.columns.indexOf('Status');
      for (const r of t.rows) drawRow(r, false, sc);
      doc.moveDown(0.6);
    }

    // ---- cover
    doc.font('Helvetica-Bold').fontSize(24).fillColor('#0f172a').text('Network Infrastructure Design', 36, 90);
    doc.font('Helvetica').fontSize(14).fillColor('#334155').text(p.name, 36, doc.y + 4);
    doc.moveDown(1);
    const meta: [string, string][] = [
      ['Organization', p.organization || '—'], ['Building', m.bundle.building?.name || '—'], ['Building type', m.bundle.building?.buildingType || '—'], ['Location', p.location || '—'],
      ['Floors', String(m.bundle.floors.length)], ['Budget', p.budget != null ? `${p.budget} ${p.settings.currency}` : 'not set'], ['Generated', new Date(m.generatedAt).toLocaleString('en-GB')],
    ];
    for (const [k, v] of meta) { doc.font('Helvetica-Bold').fontSize(9).fillColor('#64748b').text(k.toUpperCase(), 36, doc.y, { continued: true, width: 140 }); doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text('   ' + v); }
    doc.moveDown(1);
    banner('DRAFT PLANNING DOCUMENT — this design has NOT been physically validated. Estimates, assumptions and recommendations are marked as such and require technician review and a site survey.');
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Validation summary', 36, doc.y);
    doc.font('Helvetica').fontSize(9).fillColor('#334155').text(`Pass: ${m.summary.pass}   Warning: ${m.summary.warning}   Fail: ${m.summary.fail}   Unverified: ${m.summary.unverified}   —   Fully validated: ${m.summary.fullyValidated ? 'yes' : 'NO'}`, 36, doc.y);
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Legend of information types', 36, doc.y);
    para('Technician-provided: entered by the user.  Calculated: deterministic result from stated inputs and assumptions.  Estimate / Assumption: planning value, not measured.  Measured: from uploaded survey data.  Generated recommendation: proposed by the planner, not approved.  Unverified: data missing or not confirmed.');
    if (p.description) { doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Project description', 36, doc.y); para(p.description); }

    h1('1. Equipment list');
    table(equipmentTable(m), [2.2, 1.1, 1.2, 2, 1, 0.5, 2.4, 1, 1, 1.8, 2, 2, 1.1, 1]);
    h1('2. Cost report');
    table(costTable(m), [1, 4, 1, 1.4, 1.4]);

    h1('3. Logical networks & topology');
    table(m.networks, [1.3, 0.5, 1.3, 1.1, 2, 2.5, 3]);
    const conn = m.bundle.connections, dev = m.bundle.devices;
    table({
      title: 'Device connections (physical topology)', columns: ['From', 'To', 'Purpose', 'Cables', 'Cable type', 'Status'],
      rows: conn.map((c) => [dev.find((d) => d.id === c.aDeviceId)?.name ?? '?', dev.find((d) => d.id === c.bDeviceId)?.name ?? '?', c.purpose, c.count, c.cableType ? CABLE_LABEL[c.cableType] : 'not set', c.status]),
    });

    // ---- floor sheets
    for (const f of m.bundle.floors) {
      h1(`4. Floor plan — ${f.name}`);
      const file = f.previewName ? path.join(UPLOAD_DIR, f.previewName) : null;
      const top = doc.y + 4, availW = W, availH = H - (top - 36) - 20;
      if (file && fs.existsSync(file)) {
        const b = floorBounds(f);
        const k = Math.min(availW / b.w, availH / b.h);
        const ox = 36 - b.x * k + (availW - b.w * k) / 2, oy = top - b.y * k;
        const X = (x: number) => ox + x * k, Y = (y: number) => oy + y * k;
        doc.save();
        doc.rect(36 + (availW - b.w * k) / 2, top, b.w * k, b.h * k).clip();
        doc.save();
        doc.translate(X(f.alignment.x), Y(f.alignment.y)).rotate(f.alignment.rotationDeg).scale(k * f.alignment.scale);
        doc.opacity(f.alignment.opacity).image(file, 0, 0);
        doc.restore();
        doc.opacity(1);
        for (const r of m.bundle.rooms.filter((r) => r.floorId === f.id)) {
          doc.rect(X(r.geometry.x), Y(r.geometry.y), r.geometry.w * k, r.geometry.h * k).dash(2, { space: 2 }).strokeColor(r.roomType === 'equipment' || r.roomType === 'server-room' ? '#b45309' : '#64748b').lineWidth(0.6).stroke().undash();
          doc.font('Helvetica').fontSize(5.5).fillColor('#475569').text(r.name, X(r.geometry.x) + 2, Y(r.geometry.y) + 2, { width: Math.max(10, r.geometry.w * k - 4), lineBreak: false });
        }
        for (const a of m.bundle.annotations.filter((a) => a.floorId === f.id)) {
          if (a.kind === 'riser' && a.points[0]) { doc.rect(X(a.points[0].x) - 3, Y(a.points[0].y) - 3, 6, 6).fillAndStroke('#fde68a', '#92400e'); continue; }
          if (a.points.length < 2) continue;
          doc.moveTo(X(a.points[0].x), Y(a.points[0].y)); a.points.slice(1).forEach((q) => doc.lineTo(X(q.x), Y(q.y)));
          if (a.kind === 'restricted') doc.closePath().fillOpacity(0.15).fillAndStroke('#dc2626', '#dc2626').fillOpacity(1);
          else doc.strokeColor(a.kind === 'tray' ? '#7c3aed' : a.kind === 'conduit' ? '#0891b2' : '#94a3b8').lineWidth(1).stroke();
        }
        const onFloor = dev.filter((d) => d.floorId === f.id);
        for (const c of conn) {
          const route = routeCable(c,dev,m.bundle.floors,m.bundle.annotations,m.bundle);
          const points = route.legs.find(l=>l.floorId===f.id)?.points;
          if (!points) continue;
          const installed = route.status==='verified installed';
          doc.save();
          if (!installed) doc.dash(3,{space:2});
          doc.moveTo(X(points[0].x),Y(points[0].y));
          for (const p of points.slice(1)) doc.lineTo(X(p.x),Y(p.y));
          doc.strokeColor(route.conflict?'#dc2626':installed?'#15803d':'#475569').lineWidth(0.7).stroke().restore();
        }
        for (const d of onFloor) {
          doc.circle(X(d.x), Y(d.y), 3.5).fillAndStroke(COLORS[d.type] ?? '#334155', '#ffffff');
          doc.font('Helvetica-Bold').fontSize(5.5).fillColor('#0f172a').text(d.quantity > 1 ? `${d.name} ×${d.quantity}` : d.name, X(d.x) + 5, Y(d.y) - 3, { lineBreak: false });
        }
        doc.restore();
        doc.y = top + b.h * k + 4;
        doc.x = 36;
        para(`Scale: ${f.pxPerM ? `${round(f.pxPerM, 2)} px/m (technician-calibrated)` : 'NOT CALIBRATED'}.  Dashed runs unverified, green runs technician-confirmed. Dashed boxes = rooms; amber = equipment room; purple = tray; cyan = conduit; red = restricted. Device positions are ${m.bundle.devices.some((d) => d.origin === 'generated') ? 'partly PROPOSED by the planner' : 'technician-placed'}.`, 7, '#64748b');
      } else para('No floor-plan image uploaded for this floor.');
    }

    h1('5. Cabling & port allocation');
    const schedule = m.cableSchedule;
    table({...schedule,columns:schedule.columns.slice(0,11),rows:schedule.rows.map(row=>row.slice(0,11))},
      [2,1.3,1,1.3,1,1,0.9,0.9,1,1.2,1.2]);
    table({title:'Cable length breakdown',columns:[schedule.columns[0],...schedule.columns.slice(11)],
      rows:schedule.rows.map(row=>[row[0],...row.slice(11)])},[2,1,1,1,1,1,1,1,2,4]);
    for (const t of m.ports) table(t, [0.6, 0.6, 0.6, 0.7, 1, 1.6, 0.8]);
    if (m.poe.length) table({
      title: 'PoE budget summary', columns: ['Switch', 'Budget (W)', 'Known load (W)', 'Remaining (W)', 'Powered ports', 'Unknown-draw ports', 'Issues'],
      rows: m.poe.map(({ report: r, name }) => [name, r.budgetW ?? 'unknown', round(r.loadW, 1), r.remainingW != null ? round(r.remainingW, 1) : 'unknown', r.poePortsUsed, r.unknownUnits, r.portIssues.length]),
      note: 'Known load uses only technician-entered or catalog PoE draws. Ports with unknown draw are excluded from the sum and make the result unverified.',
    });

    // ---- racks
    h1('6. Rack elevations');
    if (!m.racks.length) para('No racks defined.');
    let rx = 36;
    for (const { rack, summary } of m.racks) {
      const unitH = Math.min(8, (H - 90) / rack.totalU), rw = 160;
      if (rx + rw > 36 + W) { doc.addPage(); rx = 36; }
      const topY = 90;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a').text(`${rack.name} — ${summary.usedU}/${summary.totalU}U used`, rx, topY - 14, { width: rw, lineBreak: false });
      doc.rect(rx, topY, rw, unitH * rack.totalU).strokeColor('#475569').lineWidth(0.8).stroke();
      for (let u = 1; u <= rack.totalU; u++) { const y = topY + (rack.totalU - u) * unitH; doc.moveTo(rx, y).lineTo(rx + rw, y).strokeColor('#e2e8f0').lineWidth(0.2).stroke(); if (u % 5 === 0 || u === 1) doc.font('Helvetica').fontSize(4.5).fillColor('#94a3b8').text(String(u), rx + rw + 2, y + unitH - 5, { lineBreak: false }); }
      for (const it of summary.items) {
        const h = it.heightU ?? 1;
        const y = topY + (rack.totalU - (it.uStart + h - 1)) * unitH;
        doc.rect(rx + 1, y + 0.5, rw - 2, unitH * h - 1).fillAndStroke(it.heightU == null ? '#fecaca' : (COLORS[it.device?.type ?? ''] ?? '#334155'), '#ffffff');
        doc.font('Helvetica-Bold').fontSize(Math.min(6, unitH - 1)).fillColor('#ffffff').text(it.face+' '+(it.device?.name ?? '?'), rx + 4, y + 1.5, { width: rw - 8, lineBreak: false });
      }
      rx += rw + 40;
    }
    doc.addPage();
    doc.y = 36;
    table(racksTable(m), [1, 1, 1, 2, 1, 1]);

    h1('7. Wi-Fi survey summary');
    banner('Measured data describes the EXISTING surveyed state only. Proposed AP positions are recommendations and are not verified until installed and re-surveyed.');
    for (const w of m.wifi) {
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text(w.floorName, 36, doc.y);
      if (!w.surveys.length) { para('No survey material uploaded. Wi-Fi coverage for this floor is unverified.'); continue; }
      table({ title: 'Uploaded survey material', columns: ['Name', 'Type', 'Points', 'Notes'], rows: w.surveys.map((s) => [s.name + (s.synthetic ? ' [SYNTHETIC DEMO DATA]' : ''), s.type, s.points, s.note]) });
      if (w.analysis) {
        const a = w.analysis;
        para(`Measured: ${a.usedPoints} locations, RSSI min ${a.min} / median ${a.median} / mean ${a.mean} / max ${a.max} dBm. Below ${a.thresholdDbm} dBm: ${a.weakPointPct}% of points; interpolated area: ${a.goodPct}% adequate, ${a.weakPct}% weak, ${a.noDataPct}% no data.`);
        a.notes.forEach((n) => para('• ' + n, 7.5, '#64748b'));
      }
      if (w.imageSummary) para(w.imageSummary);
      if (w.recommendations.length) table({ title: 'AP placement recommendations (NOT verified)', columns: ['Type', 'Basis', 'Confidence', 'Position (px)', 'Reason'], rows: w.recommendations.map((r) => [r.kind, r.basis, r.confidence, `${round(r.x, 0)}, ${round(r.y, 0)}`, r.reason]) }, [1, 1, 0.8, 1, 6]);
    }

    h1('8. Validation report');
    table(validationTable(m), [1.1, 0.9, 1, 2.2, 5, 3]);
    h1('9. Assumptions');
    const s = p.settings;
    para(`Project assumptions: AP coverage area ${s.apCoverageAreaM2} m² per AP; ${s.clientsPerAp} clients per AP; spare-port target ${s.expansionPercent}%; cable slack ×${s.cableSlackFactor}; service loop ${s.serviceLoopM} m per end; vertical drop ${s.dropHeightM} m per end; copper limit ${s.copperMaxM} m; weak-coverage threshold ${s.rssiThresholdDbm} dBm. All values are editable planning assumptions, not measured facts.`);

    h1('10. Pilot evidence');
    for (const file of planFiles(m.bundle.floors)) {
      const name = file.storedName;
      const source = path.join(UPLOAD_DIR, name);
      if (path.basename(name) !== name || !fs.existsSync(source) || fs.statSync(source).size !== file.size)
        throw new Error('Missing or incomplete plan attachment');
      doc.file(source, { name, type: file.mime, description: file.originalName });
    }
    const evidence = m.evidence;
    const compact = (value: string | number) => String(value).length > 220 ? String(value).slice(0, 200)+'... see evidence CSV' : value;
    table({...evidence,rows:evidence.rows.map(row=>row.map(compact))},[1,2,3,2,2]);

    // footer on every page
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(pages.start + i);
      doc.page.margins.bottom = 0; // footer sits inside the bottom margin; avoid auto page-break
      doc.font('Helvetica').fontSize(7).fillColor('#94a3b8').text(`${p.name} — DRAFT, not physically validated — page ${i + 1} of ${pages.count}`, 36, doc.page.height - 28, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}
