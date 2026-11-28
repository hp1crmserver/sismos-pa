import fs from 'fs';
import path from 'path';
import { parseIgcUpHtml, parseIgcXMarkdown } from '../src/utils/seismicClassifier.ts';

const IGCUP_TARGET_URL = 'https://sismosgeociencias.up.ac.pa/';
const IGCX_TARGET_URL = 'https://r.jina.ai/https://x.com/igcpanamaup';
const OUT_DIR = path.resolve(import.meta.dirname, '..', 'public', 'data');
const IGCUP_OUT_FILE = path.join(OUT_DIR, 'igcup-snapshot.json');
const IGCX_OUT_FILE = path.join(OUT_DIR, 'igcx-snapshot.json');

async function fetchIgcUpSnapshot() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${IGCUP_TARGET_URL}?_=${Date.now()}`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        'User-Agent': 'GeoAlert-pa/1.3 (+https://sismosgeociencias.up.ac.pa/)',
        Accept: 'text/html,application/xhtml+xml',
        'Cache-Control': 'no-cache',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const html = await res.text();
    const events = parseIgcUpHtml(html);

    if (events.length === 0) {
      throw new Error('No se encontraron eventos en el HTML de IGC-UP');
    }

    fs.writeFileSync(
      IGCUP_OUT_FILE,
      JSON.stringify({ source: 'IGC-UP', fetchedAt: Date.now(), events }, null, 2),
      'utf8'
    );
    console.log(`IGC-UP snapshot actualizado: ${events.length} eventos guardados.`);
  } catch (err) {
    console.warn(
      'Advertencia: no se pudo actualizar igcup-snapshot.json:',
      err instanceof Error ? err.message : err
    );
    if (!fs.existsSync(IGCUP_OUT_FILE)) {
      fs.writeFileSync(
        IGCUP_OUT_FILE,
        JSON.stringify({ source: 'IGC-UP', fetchedAt: 0, events: [] }, null, 2),
        'utf8'
      );
    }
  }
}

async function fetchIgcXSnapshot() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(IGCX_TARGET_URL, {
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        'User-Agent': 'GeoAlert-pa/1.3 (+https://x.com/igcpanamaup)',
        Accept: 'text/plain, text/markdown',
        'Cache-Control': 'no-cache',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const markdown = await res.text();
    const events = parseIgcXMarkdown(markdown);

    if (events.length === 0) {
      throw new Error('No se encontraron boletines sísmicos en @igcpanamaup');
    }

    fs.writeFileSync(
      IGCX_OUT_FILE,
      JSON.stringify({ source: 'IGC-X', fetchedAt: Date.now(), events }, null, 2),
      'utf8'
    );
    console.log(`IGC-X snapshot actualizado: ${events.length} eventos guardados.`);
  } catch (err) {
    console.warn(
      'Advertencia: no se pudo actualizar igcx-snapshot.json:',
      err instanceof Error ? err.message : err
    );
    if (!fs.existsSync(IGCX_OUT_FILE)) {
      fs.writeFileSync(
        IGCX_OUT_FILE,
        JSON.stringify({ source: 'IGC-X', fetchedAt: 0, events: [] }, null, 2),
        'utf8'
      );
    }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await Promise.all([fetchIgcUpSnapshot(), fetchIgcXSnapshot()]);
}

main();
