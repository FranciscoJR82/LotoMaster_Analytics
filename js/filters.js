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
