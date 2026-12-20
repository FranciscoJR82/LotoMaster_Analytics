/**
 * LotoMaster Analytics — Motor de Filtros Estatísticos (Regras Exatas)
 * Módulo puro (compatível com Main Thread e Web Worker).
 */

import { GAMES } from './config.js';

/**
 * Calcula todas as métricas combinatórias e estatísticas de um bilhete (ordenado ou não).
 * @param {number[]} ticket
 * @param {'lotofacil'|'megasena'} gameId
 * @param {number[]|Set<number>|null} lastDrawNumbers
 */
export function analyzeTicket(ticket, gameId, lastDrawNumbers = null) {
  const game = GAMES[gameId];
  const sorted = [...ticket].sort((a, b) => a - b);
  const lastSet =
    lastDrawNumbers instanceof Set
      ? lastDrawNumbers
      : Array.isArray(lastDrawNumbers)
      ? new Set(lastDrawNumbers)
      : null;

  let even = 0;
  let sum = 0;
  let repeats = 0;
  let moldura = 0;
  let primes = 0;
  let fibonacci = 0;

  const rowCounts = new Array(game.rows).fill(0);
  const colCounts = new Array(game.cols).fill(0);
  const quadCounts = gameId === 'megasena' ? [0, 0, 0, 0] : null;

  const molduraSet = game.sets.moldura;
  const primesSet = game.sets.primos || null;
  const fibSet = game.sets.fibonacci || null;

  let consecutivePairs = 0;
  let currentRun = 1;
  let maxRunLength = sorted.length > 0 ? 1 : 0;

  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i];
    sum += n;
    if ((n & 1) === 0) even++;
    if (lastSet && lastSet.has(n)) repeats++;
    if (molduraSet.has(n)) moldura++;
    if (primesSet && primesSet.has(n)) primes++;
    if (fibSet && fibSet.has(n)) fibonacci++;

    const r = Math.floor((n - 1) / game.cols);
    const c = (n - 1) % game.cols;
    rowCounts[r]++;
    colCounts[c]++;

    if (quadCounts) {
      const q = (r < 3 ? 0 : 2) + (c < 5 ? 0 : 1);
      quadCounts[q]++;
    }

    if (i > 0) {
      if (n === sorted[i - 1] + 1) {
        consecutivePairs++;
        currentRun++;
        if (currentRun > maxRunLength) maxRunLength = currentRun;
      } else {
        currentRun = 1;
      }
    }
  }

  const odd = sorted.length - even;
  const centro = sorted.length - moldura;
  const minRow = Math.min(...rowCounts);
  const maxRow = Math.max(...rowCounts);
  const minCol = Math.min(...colCounts);
  const maxCol = Math.max(...colCounts);

  const metrics = {
    size: sorted.length,
    even,
    odd,
    sum,
    repeats,
    hasLastDraw: Boolean(lastSet && lastSet.size > 0),
    moldura,
    centro,
    rowCounts,
    colCounts,
    minRow,
    maxRow,
    minCol,
    maxCol,
    consecutivePairs,
    maxRunLength
  };

  if (gameId === 'lotofacil') {
    metrics.primes = primes;
    metrics.fibonacci = fibonacci;
  } else {
    metrics.quadCounts = quadCounts;
    metrics.occupiedQuadrants = quadCounts.filter((q) => q > 0).length;
    metrics.maxPerQuadrant = Math.max(...quadCounts);
  }

  return metrics;
}

/**
 * Avalia se um bilhete passa em todos os filtros ativos (fast-path booleano + razões opcionais).
 * @param {number[]} ticket
 * @param {'lotofacil'|'megasena'} gameId
 * @param {object} filters
 * @param {Set<number>|number[]|null} lastDrawNumbers
 * @param {boolean} collectDetails
 */
export function evaluateTicketFilters(
  ticket,
  gameId,
  filters,
  lastDrawNumbers = null,
  collectDetails = false
) {
  const m = analyzeTicket(ticket, gameId, lastDrawNumbers);
  const failures = [];

  if (!filters) {
    return { passed: true, metrics: m, failures };
  }

  // 1. Pares e Ímpares
  if (filters.even?.enabled) {
    if (m.even < filters.even.min || m.even > filters.even.max) {
      if (!collectDetails) return { passed: false, metrics: m, failures: ['even'] };
      failures.push(`Pares (${m.even}) fora de [${filters.even.min}..${filters.even.max}]`);
    }
  }

  // 2. Repetidas do concurso anterior
  if (filters.repeats?.enabled && m.hasLastDraw) {
    if (m.repeats < filters.repeats.min || m.repeats > filters.repeats.max) {
      if (!collectDetails) return { passed: false, metrics: m, failures: ['repeats'] };
      failures.push(`Repetidas (${m.repeats}) fora de [${filters.repeats.min}..${filters.repeats.max}]`);
    }
  }

  // 3. Moldura e Centro/Miolo
  if (filters.moldura?.enabled) {
    if (m.moldura < filters.moldura.min || m.moldura > filters.moldura.max) {
      if (!collectDetails) return { passed: false, metrics: m, failures: ['moldura'] };
      failures.push(`Moldura (${m.moldura}) fora de [${filters.moldura.min}..${filters.moldura.max}]`);
    }
  }

  // 4. Soma das dezenas
  if (filters.sum?.enabled) {
    if (m.sum < filters.sum.min || m.sum > filters.sum.max) {
      if (!collectDetails) return { passed: false, metrics: m, failures: ['sum'] };
      failures.push(`Soma (${m.sum}) fora de [${filters.sum.min}..${filters.sum.max}]`);
    }
  }

  // 5. Distribuição por Linhas e Colunas
  if (filters.rowCol?.enabled) {
    const { minRow, maxRow, minCol, maxCol } = filters.rowCol;
    if (m.minRow < minRow || m.maxRow > maxRow || m.minCol < minCol || m.maxCol > maxCol) {
      if (!collectDetails) return { passed: false, metrics: m, failures: ['rowCol'] };
      failures.push(
        `Linhas [${m.minRow}..${m.maxRow}] ou Colunas [${m.minCol}..${m.maxCol}] fora do limite`
      );
    }
  }

  // Filtros exclusivos da Lotofácil
  if (gameId === 'lotofacil') {
    if (filters.primes?.enabled) {
      if (m.primes < filters.primes.min || m.primes > filters.primes.max) {
        if (!collectDetails) return { passed: false, metrics: m, failures: ['primes'] };
        failures.push(`Primos (${m.primes}) fora de [${filters.primes.min}..${filters.primes.max}]`);
      }
    }
    if (filters.fibonacci?.enabled) {
      if (m.fibonacci < filters.fibonacci.min || m.fibonacci > filters.fibonacci.max) {
        if (!collectDetails) return { passed: false, metrics: m, failures: ['fibonacci'] };
        failures.push(
          `Fibonacci (${m.fibonacci}) fora de [${filters.fibonacci.min}..${filters.fibonacci.max}]`
        );
      }
    }
  }

  // Filtros exclusivos da Mega-Sena
  if (gameId === 'megasena') {
    if (filters.quadrants?.enabled) {
      const { minOccupied, maxOccupied, maxPerQuadrant } = filters.quadrants;
      if (
        m.occupiedQuadrants < minOccupied ||
        m.occupiedQuadrants > maxOccupied ||
        m.maxPerQuadrant > maxPerQuadrant
      ) {
        if (!collectDetails) return { passed: false, metrics: m, failures: ['quadrants'] };
        failures.push(
          `Quadrantes (${m.occupiedQuadrants} ocupados, máx ${m.maxPerQuadrant}/quad)`
        );
      }
    }
    if (filters.consecutive?.enabled) {
      const { maxPairs, blockTriples } = filters.consecutive;
      if (m.consecutivePairs > maxPairs || (blockTriples && m.maxRunLength >= 3)) {
        if (!collectDetails) return { passed: false, metrics: m, failures: ['consecutive'] };
        failures.push(
          `Consecutivas (${m.consecutivePairs} pares, sequência máx ${m.maxRunLength})`
        );
      }
    }
  }

  return {
    passed: failures.length === 0,
    metrics: m,
    failures
  };
}

/**
 * Conta quantos filtros estão ativos no momento
 */
export function countActiveFilters(filters) {
  if (!filters) return 0;
  return Object.values(filters).filter((f) => f && f.enabled).length;
}

/**
 * Rótulos amigáveis dos filtros para diagnósticos de rejeição
 */
export const FILTER_LABELS = {
  even: 'Pares e Ímpares',
  repeats: 'Repetidas do Anterior',
  moldura: 'Moldura e Centro/Miolo',
  sum: 'Soma das Dezenas',
  primes: 'Números Primos',
  fibonacci: 'Sequência de Fibonacci',
  rowCol: 'Linhas e Colunas',
  quadrants: 'Quadrantes (Cruz 6x10)',
  consecutive: 'Sequências Consecutivas'
};

/**
 * Retorna os limites matemáticos reais dos sliders/inputs para um dado tamanho de aposta `k`
 */
export function getFilterBounds(gameId, k) {
  const game = GAMES[gameId];
  const bet = Math.max(game.minBet, Math.min(game.maxBet, parseInt(k, 10) || game.drawSize));
  const N = game.totalNumbers;
  const sumMin = (bet * (bet + 1)) / 2;
  const sumMax = (bet * (2 * N + 1 - bet)) / 2;

  if (gameId === 'lotofacil') {
    return {
      k: bet,
      evenMin: Math.max(0, bet - 13),
      evenMax: Math.min(12, bet),
      repeatsMin: Math.max(0, bet - 10),
      repeatsMax: Math.min(15, bet),
      molduraMin: Math.max(0, bet - 9),
      molduraMax: Math.min(16, bet),
      sumMin,
      sumMax,
      primesMin: Math.max(0, bet - 16),
      primesMax: Math.min(9, bet),
      fibonacciMin: Math.max(0, bet - 18),
      fibonacciMax: Math.min(7, bet),
      maxAxis: 5
    };
  }

  return {
    k: bet,
    evenMin: 0,
    evenMax: Math.min(30, bet),
    repeatsMin: 0,
    repeatsMax: Math.min(6, bet),
    molduraMin: 0,
    molduraMax: Math.min(28, bet),
    sumMin,
    sumMax,
    maxPerQuadrant: Math.min(15, bet),
    maxConsecutivePairs: Math.max(5, bet - 1),
    maxRow: Math.min(10, bet),
    maxCol: Math.min(6, bet)
  };
}

/**
 * Calcula automaticamente os padrões históricos escalonados proporcionalmente
 * para apostas simples (k0) ou múltiplas (k > k0), preservando opcionalmente
 * o estado ligado/desligado (`enabled`) dos filtros atuais do usuário.
 */
export function getScaledHistoricalFilters(gameId, k, preserveEnabledFrom = null) {
  const game = GAMES[gameId];
  const bet = Math.max(game.minBet, Math.min(game.maxBet, parseInt(k, 10) || game.drawSize));
  const bounds = getFilterBounds(gameId, bet);

  const isEnabled = (key) =>
    preserveEnabledFrom && preserveEnabledFrom[key] !== undefined
      ? Boolean(preserveEnabledFrom[key].enabled)
      : true;

  // Caso padrão (aposta simples k0): mantém exatamente os valores históricos oficiais
  if (bet === game.drawSize) {
    const base = JSON.parse(JSON.stringify(game.defaultFilters));
    if (preserveEnabledFrom) {
      for (const key of Object.keys(base)) {
        base[key].enabled = isEnabled(key);
      }
    }
    return base;
  }

  if (gameId === 'megasena') {
    // A) Mega-Sena (N = 60, k0 = 6)
    const evenMin = Math.max(bounds.evenMin, Math.floor(bet * 0.35));
    const evenMax = Math.min(bounds.evenMax, Math.ceil(bet * 0.65));

    const sumMean = bet * 30.5;
    const sumDelta = 40 + (bet - 6) * 5;
    const sumMin = Math.max(bounds.sumMin, Math.round(sumMean - sumDelta));
    const sumMax = Math.min(bounds.sumMax, Math.round(sumMean + sumDelta));

    const moldExp = bet * (28 / 60);
    const moldMargin = bet >= 10 ? 2 : 1;
    const moldMin = Math.max(bounds.molduraMin, Math.round(moldExp) - moldMargin);
    const moldMax = Math.min(bounds.molduraMax, Math.round(moldExp) + moldMargin);

    const repExp = bet * (6 / 60);
    const repMax = Math.min(bounds.repeatsMax, Math.max(1, Math.round(repExp) + (bet >= 12 ? 2 : 1)));

    const maxPairs = bet >= 13 ? 3 : bet >= 9 ? 2 : 1;
    const blockTriples = bet < 13;

    const maxRow = bet >= 13 ? 4 : bet >= 9 ? 3 : 2;
    const maxCol = bet >= 9 ? 3 : 2;
    const maxPerQuadrant = Math.min(bounds.maxPerQuadrant, Math.max(3, Math.ceil(bet / 3)));

    return {
      even: { enabled: isEnabled('even'), min: evenMin, max: evenMax },
      sum: { enabled: isEnabled('sum'), min: sumMin, max: sumMax },
      quadrants: {
        enabled: isEnabled('quadrants'),
        minOccupied: 3,
        maxOccupied: 4,
        maxPerQuadrant
      },
      repeats: { enabled: isEnabled('repeats'), min: 0, max: repMax },
      consecutive: {
        enabled: isEnabled('consecutive'),
        maxPairs,
        blockTriples
      },
      rowCol: {
        enabled: isEnabled('rowCol'),
        minRow: 0,
        maxRow,
        minCol: 0,
        maxCol
      },
      moldura: { enabled: isEnabled('moldura'), min: moldMin, max: moldMax }
    };
  }

  // B) Lotofácil (N = 25, k0 = 15)
  const evenExp = bet * (12 / 25);
  const evenMin = Math.max(bounds.evenMin, Math.floor(evenExp - 1.5));
  const evenMax = Math.min(bounds.evenMax, Math.ceil(evenExp + 1.5));

  const sumMean = bet * 13;
  const sumTol = 20 + (bet - 15) * 3;
  const sumMin = Math.max(bounds.sumMin, Math.round(sumMean - sumTol));
  const sumMax = Math.min(bounds.sumMax, Math.round(sumMean + sumTol));

  const moldExp = bet * (16 / 25);
  const moldMin = Math.max(bounds.molduraMin, Math.floor(moldExp - 1.2));
  const moldMax = Math.min(bounds.molduraMax, Math.ceil(moldExp + 1.2));

  const primesExp = bet * (9 / 25);
  const primesMin = Math.max(bounds.primesMin, Math.floor(primesExp - 1.2));
  const primesMax = Math.min(bounds.primesMax, Math.ceil(primesExp + 1.2));

  const fibExp = bet * (7 / 25);
  const fibMin = Math.max(bounds.fibonacciMin, Math.round(fibExp) - 1);
  const fibMax = Math.min(bounds.fibonacciMax, Math.round(fibExp) + 1);

  const repExp = bet * (15 / 25);
  const repMin = Math.max(bounds.repeatsMin, Math.floor(repExp - 1.2));
  const repMax = Math.min(bounds.repeatsMax, Math.ceil(repExp + 1.2));

  const maxAxis = bet >= 17 ? 5 : 4;
  const minAxis = bet >= 19 ? 2 : 1;

  return {
    even: { enabled: isEnabled('even'), min: evenMin, max: evenMax },
    repeats: { enabled: isEnabled('repeats'), min: repMin, max: repMax },
    moldura: { enabled: isEnabled('moldura'), min: moldMin, max: moldMax },
    sum: { enabled: isEnabled('sum'), min: sumMin, max: sumMax },
    primes: { enabled: isEnabled('primes'), min: primesMin, max: primesMax },
    fibonacci: { enabled: isEnabled('fibonacci'), min: fibMin, max: fibMax },
    rowCol: {
      enabled: isEnabled('rowCol'),
      minRow: minAxis,
      maxRow: maxAxis,
      minCol: minAxis,
      maxCol: maxAxis
    }
  };
}

/**
 * Retorna TODAS as chaves de filtros reprovadas por um bilhete (sem short-circuit),
 * permitindo diagnóstico imparcial do filtro mais restritivo.
 */
export function getFailingFilterKeys(ticket, gameId, filters, lastDrawNumbers = null) {
  if (!filters) return [];
  const m = analyzeTicket(ticket, gameId, lastDrawNumbers);
  const failed = [];

  if (filters.even?.enabled && (m.even < filters.even.min || m.even > filters.even.max)) {
    failed.push('even');
  }
  if (
    filters.repeats?.enabled &&
    m.hasLastDraw &&
    (m.repeats < filters.repeats.min || m.repeats > filters.repeats.max)
  ) {
    failed.push('repeats');
  }
  if (filters.moldura?.enabled && (m.moldura < filters.moldura.min || m.moldura > filters.moldura.max)) {
    failed.push('moldura');
  }
  if (filters.sum?.enabled && (m.sum < filters.sum.min || m.sum > filters.sum.max)) {
    failed.push('sum');
  }
  if (filters.rowCol?.enabled) {
    const { minRow, maxRow, minCol, maxCol } = filters.rowCol;
    if (m.minRow < minRow || m.maxRow > maxRow || m.minCol < minCol || m.maxCol > maxCol) {
      failed.push('rowCol');
    }
  }
  if (gameId === 'lotofacil') {
    if (filters.primes?.enabled && (m.primes < filters.primes.min || m.primes > filters.primes.max)) {
      failed.push('primes');
    }
    if (
      filters.fibonacci?.enabled &&
      (m.fibonacci < filters.fibonacci.min || m.fibonacci > filters.fibonacci.max)
    ) {
      failed.push('fibonacci');
    }
  } else if (gameId === 'megasena') {
    if (filters.quadrants?.enabled) {
      const { minOccupied, maxOccupied, maxPerQuadrant } = filters.quadrants;
      if (
        m.occupiedQuadrants < minOccupied ||
        m.occupiedQuadrants > maxOccupied ||
        m.maxPerQuadrant > maxPerQuadrant
      ) {
        failed.push('quadrants');
      }
    }
    if (filters.consecutive?.enabled) {
      const { maxPairs, blockTriples } = filters.consecutive;
      if (m.consecutivePairs > maxPairs || (blockTriples && m.maxRunLength >= 3)) {
        failed.push('consecutive');
      }
    }
  }

  return failed;
}
