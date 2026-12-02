import { jsPDF } from 'jspdf';
import type { SeismicEvent } from '../types/seismic';
import {
  AGENCY_FULL_NAME,
  BULLETIN_LABEL,
  SEVERITY_META,
  formatCoordinates,
  formatPanamaDate,
  formatPanamaDateTime,
  formatPanamaTime,
  getPanamaDateString,
} from './seismicFormat';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [14, 165, 233];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function drawGeoAlertIcon(doc: jsPDF, x: number, y: number, size: number): void {
  const s = size / 28;
  // Rounded dark icon container with sky border
  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(14, 165, 233);
  doc.setLineWidth(Math.max(0.35, 1.5 * s));
  doc.roundedRect(x + 1.5 * s, y + 1.5 * s, 25 * s, 25 * s, 6 * s, 6 * s, 'FD');

  // Seismic waveform trace matching app favicon/logo
  const pts: Array<[number, number]> = [
    [4.5, 14.5],
    [8.7, 14.5],
    [10.8, 8.3],
    [13.9, 19.7],
    [16.6, 11.3],
    [18.5, 14.5],
    [23.5, 14.5],
  ];
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(Math.max(0.45, 2.0 * s));
  doc.setLineCap('round');
  doc.setLineJoin('round');
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    doc.line(x + x1 * s, y + y1 * s, x + x2 * s, y + y2 * s);
  }
  doc.setLineCap('butt');
  doc.setLineJoin('miter');
}

export function exportSingleEventPdf(event: SeismicEvent, previewDataUrl?: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const sev = SEVERITY_META[event.severity];
  const [sevR, sevG, sevB] = hexToRgb(sev.hex);
  const hasPreview = Boolean(previewDataUrl && previewDataUrl.startsWith('data:image/'));

  // Header Banner with App Icon
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 25, 'F');
  doc.setFillColor(14, 165, 233);
  doc.rect(0, 25, pageW, 1.2, 'F');

  drawGeoAlertIcon(doc, margin, 5.5, 14);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('GEOALERT-PA · FICHA TÉCNICA DE EVENTO SÍSMICO', margin + 18, 12);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Fuente: ${AGENCY_FULL_NAME[event.source]}   |   Emitido: ${formatPanamaDateTime(
      Date.now()
    )} (Panamá)`,
    margin + 18,
    18.5
  );

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('v1.4', pageW - margin, 12, { align: 'right' });

  // Hero Summary Card
  const heroY = 32;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  const placeLines = doc.splitTextToSize(event.place, contentW - 50) as string[];
  const heroH = Math.max(34, 17 + placeLines.length * 6);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, heroY, contentW, heroH, 2.5, 2.5, 'FD');

  // Severity Magnitude Badge on Left
  const badgeW = 34;
  const badgeH = heroH - 6;
  doc.setFillColor(sevR, sevG, sevB);
  doc.roundedRect(margin + 3, heroY + 3, badgeW, badgeH, 2, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`MAG (${event.magType})`, margin + 3 + badgeW / 2, heroY + 9.5, { align: 'center' });

  doc.setFontSize(21);
  doc.text(event.magnitude.toFixed(1), margin + 3 + badgeW / 2, heroY + 19.5, {
    align: 'center',
  });

  doc.setFontSize(7.5);
  doc.text(`RIESGO ${sev.label.toUpperCase()}`, margin + 3 + badgeW / 2, heroY + badgeH - 2, {
    align: 'center',
  });

  // Title & Classification Tags on Right of Hero
  const heroTextX = margin + 42;
  doc.setTextColor(sevR, sevG, sevB);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(
    `${BULLETIN_LABEL[event.bulletinType].toUpperCase()}  ·  ESTADO: ${
      event.status
    }  ·  REGIÓN: ${event.regionCategory.toUpperCase()}`,
    heroTextX,
    heroY + 9.5
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  placeLines.slice(0, 3).forEach((line, idx) => {
    doc.text(line, heroTextX, heroY + 17.5 + idx * 6);
  });

  const bodyY = heroY + heroH + 7;

  if (hasPreview && previewDataUrl) {
    // Two-column balanced layout: Left = Telemetry & Specs (88mm), Right = Esri 4:5 Map Card (88mm)
    const leftW = 88;
    const gap = 6;
    const rightX = margin + leftW + gap;
    const rightW = contentW - leftW - gap; // 88mm

    // 2x2 Mini KPI Grid on Left
    const kpiW = (leftW - 3) / 2;
    const kpiH = 17;
    const kpis: Array<{ label: string; value: string; accent?: [number, number, number] }> = [
      { label: 'PROFUNDIDAD FOCAL', value: `${event.depthKm.toFixed(1)} km` },
      { label: 'FECHA LOCAL (PANAMÁ)', value: formatPanamaDate(event.timestamp) },
      { label: 'HORA LOCAL (UTC-5)', value: formatPanamaTime(event.timestamp) },
      {
        label: 'ALERTA DE TSUNAMI',
        value: event.tsunamiAlert ? 'ACTIVA (PTWC)' : 'No emitida',
        accent: event.tsunamiAlert ? [225, 29, 72] : undefined,
      },
    ];

    kpis.forEach((k, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const kx = margin + col * (kpiW + 3);
      const ky = bodyY + row * (kpiH + 3);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.roundedRect(kx, ky, kpiW, kpiH, 1.8, 1.8, 'FD');

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text(k.label, kx + 3, ky + 5.5);

      const [vr, vg, vb] = k.accent ?? [15, 23, 42];
      doc.setTextColor(vr, vg, vb);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text(k.value, kx + 3, ky + 12.5);
    });

    // Detailed Specifications Table on Left
    let specY = bodyY + (kpiH + 3) * 2 + 5;
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, specY, leftW, 7.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('PARÁMETROS OFICIALES DEL BOLETÍN', margin + 3, specY + 5);
    specY += 7.5;

    const specs: Array<[string, string]> = [
      ['Coordenadas', formatCoordinates(event.lat, event.lon)],
      ['Región', event.regionCategory],
      ['Hora Panamá', formatPanamaDateTime(event.timestamp)],
      ['Zona Horaria', 'América/Panamá (UTC-5)'],
      ['Agencia', AGENCY_FULL_NAME[event.source]],
      ['ID Evento', event.sourceEventId],
      ['Enlace', event.url],
    ];

    if (event.mmi != null) specs.push(['Intensidad MMI', event.mmi.toFixed(1)]);
    if (event.feltReports != null) specs.push(['Reportes Sentidos', String(event.feltReports)]);
    if (event.pagerAlert) specs.push(['PAGER USGS', event.pagerAlert.toUpperCase()]);

    specs.forEach(([label, val], idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const valLines = doc.splitTextToSize(val, leftW - 30) as string[];
      const lineCount = Math.min(2, Math.max(1, valLines.length));
      const rowH = lineCount * 4 + 3.5;

      if (idx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, specY, leftW, rowH, 'F');
      }
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, specY + rowH, margin + leftW, specY + rowH);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(71, 85, 105);
      doc.text(label, margin + 2.5, specY + 5);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      valLines.slice(0, 2).forEach((l, li) => {
        doc.text(l, margin + 28, specY + 5 + li * 4);
      });

      specY += rowH;
    });

    // Operational Note below left table if room remains
    if (specY + 20 < pageH - 22) {
      specY += 4;
      doc.setFillColor(240, 249, 255);
      doc.setDrawColor(186, 230, 253);
      doc.roundedRect(margin, specY, leftW, 18, 1.8, 1.8, 'FD');
      doc.setTextColor(3, 105, 161);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('RECOMENDACIÓN DE MONITOREO', margin + 3, specY + 5.5);
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      const noteLines = doc.splitTextToSize(
        'Verifique actualizaciones y réplicas en canales oficiales del IGC-UP y SINAPROC Panamá.',
        leftW - 6
      ) as string[];
      noteLines.slice(0, 2).forEach((nl, i) => {
        doc.text(nl, margin + 3, specY + 10.5 + i * 3.8);
      });
    }

    // Right Column: Framed 4:5 Esri Map Graphic
    const imgW = rightW - 6; // 82mm
    const imgH = (imgW * 5) / 4; // 102.5mm exact 4:5
    const cardH = imgH + 17;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(rightX, bodyY, rightW, cardH, 2.2, 2.2, 'FD');

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('VISUALIZACIÓN CARTOGRÁFICA ESRI (4:5)', rightX + 3.5, bodyY + 5.8);

    doc.addImage(previewDataUrl, 'PNG', rightX + 3, bodyY + 8.5, imgW, imgH);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(
      `Epicentro: ${formatCoordinates(event.lat, event.lon)}  ·  ${event.source}`,
      rightX + rightW / 2,
      bodyY + cardH - 3,
      { align: 'center' }
    );
  } else {
    // Full-width layout when no 4:5 preview image is attached
    const kpiW = (contentW - 9) / 4;
    const kpiH = 19;
    const fullKpis: Array<{ label: string; value: string; accent?: [number, number, number] }> = [
      { label: 'PROFUNDIDAD', value: `${event.depthKm.toFixed(1)} km` },
      { label: 'FECHA (PANAMÁ)', value: formatPanamaDate(event.timestamp) },
      { label: 'HORA (UTC-5)', value: formatPanamaTime(event.timestamp) },
      {
        label: 'TSUNAMI',
        value: event.tsunamiAlert ? 'ACTIVA (PTWC)' : 'No emitida',
        accent: event.tsunamiAlert ? [225, 29, 72] : undefined,
      },
    ];

    fullKpis.forEach((k, idx) => {
      const kx = margin + idx * (kpiW + 3);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(kx, bodyY, kpiW, kpiH, 2, 2, 'FD');
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(k.label, kx + 3.5, bodyY + 6);

      const [vr, vg, vb] = k.accent ?? [15, 23, 42];
      doc.setTextColor(vr, vg, vb);
      doc.setFontSize(11);
      doc.text(k.value, kx + 3.5, bodyY + 13.5);
    });

    let specY = bodyY + kpiH + 8;
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, specY, contentW, 8.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('PARÁMETROS SISMOLÓGICOS Y METADATOS DEL BOLETÍN', margin + 4, specY + 5.8);
    specY += 8.5;

    const rows: Array<[string, string]> = [
      ['Magnitud Oficial', `${event.magnitude.toFixed(1)} ${event.magType}`],
      ['Profundidad Focal', `${event.depthKm.toFixed(1)} km`],
      ['Coordenadas Epicentrales', formatCoordinates(event.lat, event.lon)],
      ['Región Geográfica', event.regionCategory],
      ['Fecha y Hora Local (Panamá)', formatPanamaDateTime(event.timestamp)],
      ['Zona Horaria Oficial', 'Hora Local de Panamá (America/Panama, UTC-5)'],
      ['Agencia Emisora', AGENCY_FULL_NAME[event.source]],
      ['Alerta de Tsunami', event.tsunamiAlert ? 'ACTIVA — Verificar boletín PTWC' : 'No emitida'],
      ['Identificador del Evento', event.sourceEventId],
      ['Enlace Oficial', event.url],
    ];
    if (event.mmi != null) rows.push(['Intensidad Instrumental (MMI)', event.mmi.toFixed(1)]);
    if (event.feltReports != null) rows.push(['Reportes Sentidos', String(event.feltReports)]);
    if (event.pagerAlert) rows.push(['Nivel PAGER USGS', event.pagerAlert.toUpperCase()]);

    rows.forEach(([label, value], idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const valLines = doc.splitTextToSize(value, contentW - 68) as string[];
      const rowH = Math.max(9.5, valLines.length * 4.8 + 4.5);

      if (idx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, specY, contentW, rowH, 'F');
      }
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, specY + rowH, margin + contentW, specY + rowH);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(71, 85, 105);
      doc.text(label, margin + 4, specY + 6);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      valLines.forEach((l, li) => {
        doc.text(l, margin + 62, specY + 6 + li * 4.8);
      });

      specY += rowH;
    });
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, pageH - 18, pageW - margin, pageH - 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'GeoAlert-pa v1.4 · Datos oficiales de IGC-UP, IGC-X (@igcpanamaup), USGS y EMSC · Hora Local Panamá (UTC-5)',
    margin,
    pageH - 13
  );
  doc.setFont('helvetica', 'bold');
  doc.text(
    'Desarrollado por HP1CRM y potenciado con herramientas de IA.',
    margin,
    pageH - 8.5
  );

  doc.save(`boletin-sismo-${event.source.toLowerCase()}-${event.magnitude.toFixed(1)}.pdf`);
}

export function exportHistoryReportPdf(
  events: SeismicEvent[],
  filterDescription: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 20, 'F');
    doc.setFillColor(14, 165, 233);
    doc.rect(0, 20, pageW, 0.9, 'F');

    drawGeoAlertIcon(doc, 12, 3.5, 13);

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.text('GEOALERT-PA v1.4 · REPORTE HISTÓRICO DE MONITOREO SÍSMICO', 28, 9.5);
    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `Agencias: IGC-UP · IGC-X · USGS · EMSC   |   Generado: ${formatPanamaDateTime(
        Date.now()
      )} (Panamá)   |   Página ${pageNum}`,
      28,
      15.5
    );
  };

  drawHeader(1);

  // Filter Summary & KPIs
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(8.8);
  const filterLines = doc.splitTextToSize(`Criterios de filtro: ${filterDescription}`, pageW - 24) as string[];
  doc.text(filterLines[0] || `Criterios de filtro: ${filterDescription}`, 12, 27.5);

  const maxMag = events.length ? Math.max(...events.map((e) => e.magnitude)) : 0;
  const avgDepth = events.length
    ? events.reduce((acc, e) => acc + e.depthKm, 0) / events.length
    : 0;
  const countByAgency = {
    'IGC-UP': events.filter((e) => e.source === 'IGC-UP').length,
    'IGC-X': events.filter((e) => e.source === 'IGC-X').length,
    USGS: events.filter((e) => e.source === 'USGS').length,
    EMSC: events.filter((e) => e.source === 'EMSC').length,
  };

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(12, 32, pageW - 24, 14, 2, 2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `Total: ${events.length} eventos   |   Magnitud máxima: ${
      events.length ? maxMag.toFixed(1) : '—'
    }   |   Prof. media: ${events.length ? avgDepth.toFixed(1) : '—'} km   |   IGC-UP: ${
      countByAgency['IGC-UP']
    } · IGC-X: ${countByAgency['IGC-X']} · USGS: ${countByAgency.USGS} · EMSC: ${countByAgency.EMSC}`,
    16,
    41
  );

  // Table Headers
  let y = 54;
  const drawTableHeader = () => {
    doc.setFillColor(30, 41, 59);
    doc.rect(12, y, pageW - 24, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('AGENCIA', 14, y + 5.5);
    doc.text('MAG', 36, y + 5.5);
    doc.text('RIESGO', 52, y + 5.5);
    doc.text('AVISO', 76, y + 5.5);
    doc.text('PROF.', 102, y + 5.5);
    doc.text('COORDENADAS', 120, y + 5.5);
    doc.text('UBICACIÓN / REGIÓN', 165, y + 5.5);
    doc.text('FECHA LOCAL (PANAMÁ)', 242, y + 5.5);
    y += 8;
  };

  const drawPageFooter = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'GeoAlert-pa v1.4 · Desarrollado por HP1CRM y potenciado con herramientas de IA.',
      12,
      pageH - 7
    );
  };

  drawTableHeader();
  drawPageFooter();

  let pageNum = 1;
  events.slice(0, 250).forEach((ev, idx) => {
    if (y > pageH - 18) {
      doc.addPage();
      pageNum += 1;
      drawHeader(pageNum);
      drawPageFooter();
      y = 28;
      drawTableHeader();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(12, y, pageW - 24, 7.5, 'F');
    }

    const sev = SEVERITY_META[ev.severity];
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(ev.source, 14, y + 5);
    doc.text(ev.magnitude.toFixed(1), 36, y + 5);

    doc.setFont('helvetica', 'normal');
    doc.text(sev.label, 52, y + 5);
    doc.text(BULLETIN_LABEL[ev.bulletinType], 76, y + 5);
    doc.text(`${ev.depthKm.toFixed(1)} km`, 102, y + 5);
    doc.text(formatCoordinates(ev.lat, ev.lon), 120, y + 5);

    const placeTrunc =
      ev.place.length > 44 ? `${ev.place.slice(0, 41)}...` : ev.place;
    doc.text(placeTrunc, 165, y + 5);
    doc.text(formatPanamaDateTime(ev.timestamp), 242, y + 5);

    y += 7.5;
  });

  doc.save(`reporte-sismico-historial-${getPanamaDateString()}.pdf`);
}
