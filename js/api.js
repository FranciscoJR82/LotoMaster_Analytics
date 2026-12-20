/**
 * LotoMaster Analytics — API Pública de Loterias + Parser CSV/JSON + Fallback Offline
 */

import { GAMES } from './config.js';
import { MOCK_DRAWS } from './mockData.js';
import { Storage } from './storage.js';

const FETCH_TIMEOUT_MS = 6500;

async function fetchJsonWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normaliza qualquer formato de objeto de sorteio para:
 * { concurso: number, data: string, dezenas: number[] }
 */
function normalizeDrawRecord(raw, gameId) {
  const game = GAMES[gameId];
  if (!raw || typeof raw !== 'object') return null;

  const rawList =
    raw.listaDezenas ||
    raw.dezenas ||
    raw.dezenasOrdemSorteio ||
    raw.numeros ||
    raw.numbers ||
    (Array.isArray(raw) ? raw : null);

  if (!Array.isArray(rawList)) return null;

  const dezenas = Array.from(
    new Set(
      rawList
        .map((n) => parseInt(String(n).trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= game.totalNumbers)
    )
  ).sort((a, b) => a - b);

  if (dezenas.length !== game.drawSize) return null;

  const concurso =
    parseInt(raw.numero ?? raw.concurso ?? raw.id ?? raw.draw ?? 0, 10) || 0;
  const data =
    raw.dataApuracao || raw.data || raw.date || raw.dataSorteio || '—';

  return { concurso, data: String(data), dezenas };
}

function deduplicateAndSortDraws(draws) {
  const map = new Map();
  let syntheticId = 1;
  for (const d of draws) {
    if (!d) continue;
    const key = d.concurso > 0 ? `c_${d.concurso}` : `s_${syntheticId++}_${d.dezenas.join('-')}`;
    if (!map.has(key)) {
      map.set(key, d);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.concurso - a.concurso);
}

/**
 * Busca resultados na API comunitária Heroku (retorna histórico completo ou últimos sorteios)
 */
async function tryHerokuApi(gameId) {
  const slug = GAMES[gameId].apiSlugs.heroku;
  const url = `https://loteriascaixa-api.herokuapp.com/api/${slug}`;
  const data = await fetchJsonWithTimeout(url, 8000);
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Resposta vazia da API Heroku');
  }
  const normalized = data
    .slice(0, 120)
    .map((item) => normalizeDrawRecord(item, gameId))
    .filter(Boolean);
  if (normalized.length === 0) throw new Error('Nenhum concurso válido encontrado');
  return deduplicateAndSortDraws(normalized);
}

/**
 * Busca último concurso e janela recente na API Oficial Caixa
 */
async function tryCaixaOfficialApi(gameId) {
  const slug = GAMES[gameId].apiSlugs.caixa;
  const baseUrl = `https://servicebus2.caixa.gov.br/portaldeloterias/api/${slug}/`;
  const latestRaw = await fetchJsonWithTimeout(baseUrl, FETCH_TIMEOUT_MS);
  const latest = normalizeDrawRecord(latestRaw, gameId);
  if (!latest) throw new Error('Formato inválido da API Caixa');

  const collected = [latest];
  // Tenta buscar mais 14 concursos anteriores em paralelo para enriquecer o painel
  if (latest.concurso > 15) {
    const prevNums = Array.from({ length: 14 }, (_, i) => latest.concurso - 1 - i);
    const results = await Promise.allSettled(
      prevNums.map((num) => fetchJsonWithTimeout(`${baseUrl}${num}`, 4500))
    );
    for (const r of results) {
      if (r.status === 'fulfilled') {
        const norm = normalizeDrawRecord(r.value, gameId);
        if (norm) collected.push(norm);
      }
    }
  }
  return deduplicateAndSortDraws(collected);
}

/**
 * Busca último concurso na API alternativa Guidi
 */
async function tryGuidiApi(gameId) {
  const slug = GAMES[gameId].apiSlugs.guidi;
  const latestRaw = await fetchJsonWithTimeout(
    `https://api.guidi.dev.br/loteria/${slug}/ultimo`,
    FETCH_TIMEOUT_MS
  );
  const latest = normalizeDrawRecord(latestRaw, gameId);
  if (!latest) throw new Error('Formato inválido da API Guidi');

  const collected = [latest];
  if (latest.concurso > 10) {
    const prevNums = Array.from({ length: 14 }, (_, i) => latest.concurso - 1 - i);
    const results = await Promise.allSettled(
      prevNums.map((num) =>
        fetchJsonWithTimeout(`https://api.guidi.dev.br/loteria/${slug}/${num}`, 4500)
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled') {
        const norm = normalizeDrawRecord(r.value, gameId);
        if (norm) collected.push(norm);
      }
    }
  }
  return deduplicateAndSortDraws(collected);
}

/**
 * Carrega os resultados com cascata resiliente:
 * API pública -> LocalStorage -> Dados de Exemplo (Mock)
 */
export async function loadLotteryHistory(gameId, { forceNetwork = false } = {}) {
  const cached = Storage.getDraws(gameId);

  // Se não for atualização forçada e já temos cache recente (< 6h) que não é mock, usa cache instantâneo
  if (!forceNetwork && cached && Array.isArray(cached.draws) && cached.draws.length > 0) {
    const ageMs = Date.now() - new Date(cached.updatedAt || 0).getTime();
    if (cached.source === 'upload' || (cached.source === 'api' && ageMs < 6 * 3600 * 1000)) {
      return {
        draws: cached.draws,
        source: cached.source,
        sourceLabel:
          cached.source === 'upload'
            ? 'Arquivo Importado (Local)'
            : 'API Caixa (Cache Local)',
        updatedAt: cached.updatedAt
      };
    }
  }

  // Tenta as APIs públicas em ordem de melhor completude/CORS
  const providers = [
    { name: 'API Pública Loterias', fn: () => tryHerokuApi(gameId) },
    { name: 'API Oficial Caixa', fn: () => tryCaixaOfficialApi(gameId) },
    { name: 'API Espelho Loterias', fn: () => tryGuidiApi(gameId) }
  ];

  for (const provider of providers) {
    try {
      const draws = await provider.fn();
      if (draws && draws.length > 0) {
        // Se a API trouxe poucos concursos, complementa estatísticas ou salva direto
        Storage.saveDraws(gameId, draws, 'api');
        return {
          draws,
          source: 'api',
          sourceLabel: `${provider.name} (Online)`,
          updatedAt: new Date().toISOString()
        };
      }
    } catch {
      // Silenciosamente avança para próximo fallback (CORS / rede)
    }
  }

  // Fallback 1: Cache salvo anteriormente no LocalStorage
  if (cached && Array.isArray(cached.draws) && cached.draws.length > 0) {
    return {
      draws: cached.draws,
      source: cached.source || 'cache',
      sourceLabel: 'Cache Offline (LocalStorage)',
      updatedAt: cached.updatedAt
    };
  }

  // Fallback 2: Conjunto de dados de exemplo embutido
  const mock = MOCK_DRAWS[gameId].map((d) => ({ ...d, dezenas: [...d.dezenas] }));
  Storage.saveDraws(gameId, mock, 'mock');
  return {
    draws: mock,
    source: 'mock',
    sourceLabel: 'Base Demonstrativa (Offline)',
    updatedAt: new Date().toISOString()
  };
}

/**
 * Faz o parse de arquivos CSV ou JSON enviados pelo usuário
 */
export function parseUploadedHistoryFile(fileText, fileName, gameId) {
  const game = GAMES[gameId];
  const trimmed = fileText.trim();
  if (!trimmed) throw new Error('O arquivo enviado está vazio.');

  const isJson =
    fileName.toLowerCase().endsWith('.json') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('{');

  const parsedDraws = [];

  if (isJson) {
    let json;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new Error('JSON inválido. Verifique a sintaxe do arquivo.');
    }
    const items = Array.isArray(json)
      ? json
      : Array.isArray(json.resultados)
      ? json.resultados
      : Array.isArray(json.draws)
      ? json.draws
      : Array.isArray(json.concursos)
      ? json.concursos
      : [json];

    for (const item of items) {
      const norm = normalizeDrawRecord(item, gameId);
      if (norm) parsedDraws.push(norm);
    }
  } else {
    // CSV / TSV / TXT
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    let fallbackConcurso = lines.length;

    for (const line of lines) {
      // Detecta delimitador dominante
      const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : line.includes(',') ? ',' : /\s+/;
      const cols = line.split(sep).map((c) => c.replace(/^["']|["']$/g, '').trim());

      // Ignora cabeçalho (quando há muitas palavras e quase nenhum número)
      const numericTokens = cols.filter((c) => /^\d+$/.test(c));
      if (numericTokens.length < game.drawSize) continue;

      // Extrai data se existir (dd/mm/aaaa ou aaaa-mm-dd)
      const dateCol = cols.find((c) => /^\d{2}\/\d{2}\/\d{4}$/.test(c) || /^\d{4}-\d{2}-\d{2}$/.test(c)) || '—';

      let concurso = 0;
      let candidateNums = [];

      // Se a primeira coluna for número de concurso (> totalNumbers ou existem mais colunas numéricas que drawSize)
      if (numericTokens.length > game.drawSize) {
        const firstInt = parseInt(numericTokens[0], 10);
        concurso = firstInt;
        candidateNums = numericTokens.slice(1).map((n) => parseInt(n, 10));
      } else {
        concurso = fallbackConcurso--;
        candidateNums = numericTokens.map((n) => parseInt(n, 10));
      }

      // Seleciona os primeiros drawSize números válidos dentro de [1..totalNumbers]
      const validSet = new Set();
      for (const n of candidateNums) {
        if (n >= 1 && n <= game.totalNumbers) {
          validSet.add(n);
          if (validSet.size === game.drawSize) break;
        }
      }

      if (validSet.size === game.drawSize) {
        parsedDraws.push({
          concurso,
          data: dateCol,
          dezenas: Array.from(validSet).sort((a, b) => a - b)
        });
      }
    }
  }

  const finalDraws = deduplicateAndSortDraws(parsedDraws);
  if (finalDraws.length === 0) {
    throw new Error(
      `Nenhum sorteio válido de ${game.name} (${game.drawSize} dezenas entre 01 e ${game.totalNumbers}) foi identificado no arquivo.`
    );
  }

  Storage.saveDraws(gameId, finalDraws, 'upload');
  return finalDraws;
}
