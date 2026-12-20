/**
 * LotoMaster Analytics — Motor Combinatório, Desdobramento e Fechamento (Greedy Set Cover)
 * Suporta execução em Web Worker (padrão) com fallback assíncrono em lotes.
 */

import { GAMES } from './config.js';
import { evaluateTicketFilters, getFailingFilterKeys, FILTER_LABELS } from './filters.js';

/**
 * Coeficiente binomial exato C(n, k) com BigInt
 */
export function combinationsBigInt(n, k) {
  if (k < 0 || k > n) return 0n;
  if (k === 0 || k === n) return 1n;
  const r = Math.min(k, n - k);
  let res = 1n;
  for (let i = 1; i <= r; i++) {
    res = (res * BigInt(n - r + i)) / BigInt(i);
  }
  return res;
}

/**
 * Custo unitário de um bilhete de k dezenas em relação à aposta mínima (drawSize)
 */
export function singleTicketCost(gameId, k) {
  const game = GAMES[gameId];
  const combos = Number(combinationsBigInt(k, game.drawSize));
  return combos * game.basePrice;
}

/**
 * SWAR popcount para inteiros de 32 bits sem sinal
 */
export function popcount32(x) {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Converte máscara de bits do pool variável + fixas para array ordenado de dezenas
 */
function maskToTicket(mask, variablePool, fixedNumbers) {
  const ticket = [...fixedNumbers];
  let m = mask;
  let idx = 0;
  while (m !== 0) {
    if (m & 1) ticket.push(variablePool[idx]);
    m >>>= 1;
    idx++;
  }
  return ticket.sort((a, b) => a - b);
}

/**
 * Gera todas as máscaras de bits de tamanho r dentro de n elementos (n <= 30)
 */
function generateBitmaskCombinations(n, r) {
  const total = Number(combinationsBigInt(n, r));
  const out = new Uint32Array(total);
  if (r === 0) {
    out[0] = 0;
    return out;
  }
  // Gosper's hack (rápido e sem recursão)
  let mask = (1 << r) - 1;
  const limit = 1 << n;
  let pos = 0;
  while (mask < limit && pos < total) {
    out[pos++] = mask;
    const c = mask & -mask;
    const u = mask + c;
    mask = (((u ^ mask) >>> 2) / c) | u;
  }
  return out;
}

/**
 * Gera todas as combinações (arrays) de tamanho r de um array `arr`
 */
function* combinationsGenerator(arr, r) {
  const n = arr.length;
  if (r === 0) {
    yield [];
    return;
  }
  if (r > n) return;
  const idx = Array.from({ length: r }, (_, i) => i);
  while (true) {
    yield idx.map((i) => arr[i]);
    let i = r - 1;
    while (i >= 0 && idx[i] === i + n - r) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < r; j++) {
      idx[j] = idx[j - 1] + 1;
    }
  }
}

/**
 * Amostra aleatória sem reposição de k elementos de um array
 */
function sampleWithoutReplacement(pool, k) {
  const copy = [...pool];
  const n = copy.length;
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(Math.random() * (n - i));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, k).sort((a, b) => a - b);
}

/**
 * Gerador Estatístico (Módulo 2): gera `count` jogos únicos de `betSize` dezenas
 * respeitando fixas/excluídas opcionais e todos os filtros estatísticos ativos.
 */
export function generateFilteredGames({
  gameId,
  betSize,
  count,
  filters,
  lastDrawNumbers = null,
  fixedNumbers = [],
  excludedNumbers = []
}) {
  const start = performance.now();
  const game = GAMES[gameId];
  const fixedSet = new Set(fixedNumbers);
  const excludedSet = new Set(excludedNumbers);

  const pool = [];
  for (let n = 1; n <= game.totalNumbers; n++) {
    if (!fixedSet.has(n) && !excludedSet.has(n)) pool.push(n);
  }

  const needed = betSize - fixedNumbers.length;
  if (needed < 0 || needed > pool.length) {
    throw new Error('Quantidade de dezenas disponíveis incompatível com o tamanho da aposta.');
  }

  const lastSet = lastDrawNumbers ? new Set(lastDrawNumbers) : null;
  const seen = new Set();
  const tickets = [];
  const maxAttempts = Math.min(250000, Math.max(30000, count * 1800));
  let attempts = 0;

  // Amostragem imparcial de rejeições para diagnosticar qual filtro mais bloqueou combinações
  const rejectionCounts = {};
  let sampledRejections = 0;
  const DIAG_SAMPLE_LIMIT = 1200;

  while (tickets.length < count && attempts < maxAttempts) {
    attempts++;
    const picked = sampleWithoutReplacement(pool, needed);
    const ticket =
      fixedNumbers.length > 0 ? [...fixedNumbers, ...picked].sort((a, b) => a - b) : picked;

    const key = ticket.join('-');
    if (seen.has(key)) continue;

    const res = evaluateTicketFilters(ticket, gameId, filters, lastSet, false);
    if (res.passed) {
      seen.add(key);
      tickets.push({
        dezenas: ticket,
        metrics: res.metrics
      });
    } else if (sampledRejections < DIAG_SAMPLE_LIMIT) {
      sampledRejections++;
      const failedKeys = getFailingFilterKeys(ticket, gameId, filters, lastSet);
      for (const fk of failedKeys) {
        rejectionCounts[fk] = (rejectionCounts[fk] || 0) + 1;
      }
    }
  }

  let topBlocker = null;
  if (tickets.length < count && sampledRejections > 0) {
    let bestKey = null;
    let bestCount = 0;
    for (const [k, v] of Object.entries(rejectionCounts)) {
      if (v > bestCount) {
        bestCount = v;
        bestKey = k;
      }
    }
    if (bestKey) {
      topBlocker = {
        key: bestKey,
        label: FILTER_LABELS[bestKey] || bestKey,
        count: bestCount,
        pct: Math.round((bestCount / sampledRejections) * 100)
      };
    }
  }

  return {
    tickets,
    attempts,
    requested: count,
    topBlocker,
    elapsedMs: Math.round(performance.now() - start)
  };
}

/**
 * Executa Desdobramento Completo (sincronamente ou com callback de progresso)
 */
export async function executeFullUnfolding(params, onProgress = null, shouldCancel = () => false) {
  const start = performance.now();
  const {
    gameId,
    selectedNumbers,
    fixedNumbers = [],
    betSize,
    applyFilters = false,
    filters = null,
    lastDrawNumbers = null,
    maxRawLimit = 50000
  } = params;

  const fixedSet = new Set(fixedNumbers);
  const variablePool = selectedNumbers.filter((n) => !fixedSet.has(n)).sort((a, b) => a - b);
  const fixedSorted = [...fixedNumbers].sort((a, b) => a - b);
  const r = betSize - fixedSorted.length;

  if (r < 0 || r > variablePool.length) {
    throw new Error('Seleção inválida: ajuste o total de dezenas e dezenas fixas.');
  }

  const totalRawBig = combinationsBigInt(variablePool.length, r);
  if (totalRawBig > BigInt(maxRawLimit)) {
    throw new Error(
      `Desdobramento completo geraria ${totalRawBig.toLocaleString('pt-BR')} jogos (limite seguro: ${maxRawLimit.toLocaleString('pt-BR')}). Utilize o Fechamento Matemático (Matriz Reduzida) ou selecione mais dezenas fixas.`
    );
  }

  const totalRaw = Number(totalRawBig);
  const lastSet = lastDrawNumbers ? new Set(lastDrawNumbers) : null;
  const tickets = [];
  let processed = 0;
  let filteredOut = 0;
  let lastReport = performance.now();

  for (const combo of combinationsGenerator(variablePool, r)) {
    if (shouldCancel()) {
      return { cancelled: true, tickets: [], totalRaw, filteredOut, elapsedMs: 0 };
    }

    const ticket = fixedSorted.length > 0 ? [...fixedSorted, ...combo].sort((a, b) => a - b) : combo;
    processed++;

    if (applyFilters && filters) {
      const check = evaluateTicketFilters(ticket, gameId, filters, lastSet, false);
      if (check.passed) {
        tickets.push(ticket);
      } else {
        filteredOut++;
      }
    } else {
      tickets.push(ticket);
    }

    if (processed % 500 === 0) {
      const now = performance.now();
      if (now - lastReport > 60) {
        lastReport = now;
        if (onProgress) {
          onProgress({
            pct: Math.min(99, Math.round((processed / totalRaw) * 100)),
            generated: tickets.length,
            message: `Desdobrando ${processed.toLocaleString('pt-BR')} de ${totalRaw.toLocaleString('pt-BR')} combinações...`
          });
        }
        // Cede controle no fallback de thread principal
        if (typeof WorkerGlobalScope === 'undefined') {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    }
  }

  return {
    cancelled: false,
    mode: 'completo',
    tickets,
    totalRaw,
    filteredOut,
    coveragePct: applyFilters && filteredOut > 0 ? null : 100,
    exactProof: !applyFilters || filteredOut === 0,
    elapsedMs: Math.round(performance.now() - start)
  };
}

/**
 * Gera uma máscara aleatória de tamanho `r` dentro de `n` bits
 */
function randomMask(n, r) {
  let mask = 0;
  let count = 0;
  while (count < r) {
    const bit = 1 << Math.floor(Math.random() * n);
    if ((mask & bit) === 0) {
      mask |= bit;
      count++;
    }
  }
  return mask;
}

/**
 * Constrói uma máscara candidata de tamanho `r` ancorada em um cenário não coberto `scenarioMask`
 */
function candidateNearScenario(scenarioMask, n, r, mPrime) {
  if (r === mPrime) return scenarioMask;
  let mask = scenarioMask;
  if (r > mPrime) {
    let added = 0;
    const need = r - mPrime;
    while (added < need) {
      const bit = 1 << Math.floor(Math.random() * n);
      if ((mask & bit) === 0) {
        mask |= bit;
        added++;
      }
    }
    return mask;
  }
  // r < mPrime: seleciona r bits presentes no cenário
  const bits = [];
  for (let i = 0; i < n; i++) {
    if (scenarioMask & (1 << i)) bits.push(i);
  }
  const picked = sampleWithoutReplacement(bits, r);
  let out = 0;
  for (const b of picked) out |= 1 << b;
  return out;
}

/**
 * Executa Fechamento Matemático (Matriz Reduzida) via Greedy Set Cover (Cobertura Gulosa)
 * Otimizado com Bitmasks de 32 bits e SWAR Popcount.
 */
export async function executeGreedySetCover(params, onProgress = null, shouldCancel = () => false) {
  const start = performance.now();
  const {
    gameId,
    selectedNumbers,
    fixedNumbers = [],
    betSize,
    guaranteeT,
    conditionM,
    applyFilters = false,
    filters = null,
    lastDrawNumbers = null,
    maxTickets = 1500
  } = params;

  const fixedSet = new Set(fixedNumbers);
  const variablePool = selectedNumbers.filter((n) => !fixedSet.has(n)).sort((a, b) => a - b);
  const fixedSorted = [...fixedNumbers].sort((a, b) => a - b);

  const nPrime = variablePool.length;
  const f = fixedSorted.length;
  const r = betSize - f;
  const mPrime = Math.min(nPrime, conditionM - f);
  const tPrime = guaranteeT - f;

  if (r < 0 || r > nPrime) {
    throw new Error('Configuração inválida de dezenas selecionadas e fixas.');
  }

  if (nPrime > 30) {
    throw new Error(
      'O motor de fechamento por bitmask suporta até 30 dezenas variáveis (+ fixas). Reduza a quantidade selecionada.'
    );
  }

  // Caso trivial: as dezenas fixas já garantem a pontuação t sozinhas
  if (tPrime <= 0 || r === nPrime) {
    const single = [...fixedSorted, ...variablePool.slice(0, r)].sort((a, b) => a - b);
    return {
      cancelled: false,
      mode: 'reduzido',
      tickets: [single],
      totalRaw: Number(combinationsBigInt(nPrime, r)),
      scenariosTotal: 1,
      scenariosCovered: 1,
      coveragePct: 100,
      exactProof: true,
      filteredOut: 0,
      elapsedMs: Math.round(performance.now() - start)
    };
  }

  const lastSet = lastDrawNumbers ? new Set(lastDrawNumbers) : null;
  const totalScenariosBig = combinationsBigInt(nPrime, mPrime);
  const totalCandidatesBig = combinationsBigInt(nPrime, r);

  // Decide entre modo Exato (100% prova matemática) ou Heurístico de Alta Escala (universo amostrado)
  const EXACT_SCENARIO_LIMIT = 22000;
  const EXACT_CANDIDATE_LIMIT = 35000;
  const useExactMode =
    totalScenariosBig <= BigInt(EXACT_SCENARIO_LIMIT) &&
    totalCandidatesBig <= BigInt(EXACT_CANDIDATE_LIMIT);

  if (onProgress) {
    onProgress({
      pct: 5,
      generated: 0,
      message: useExactMode
        ? `Montando espaço combinatório exato (${totalScenariosBig.toLocaleString('pt-BR')} cenários)...`
        : 'Espaço de alta dimensão detectado — iniciando Cobertura Gulosa de Alta Escala...'
    });
  }

  let uncovered;
  let scenariosTotal = 0;

  if (useExactMode) {
    uncovered = generateBitmaskCombinations(nPrime, mPrime);
    scenariosTotal = uncovered.length;
  } else {
    // Amostra 12.000 cenários distintos de tamanho mPrime
    const sampleSize = 12000;
    const scenSet = new Set();
    let guard = 0;
    while (scenSet.size < sampleSize && guard < sampleSize * 6) {
      guard++;
      scenSet.add(randomMask(nPrime, mPrime));
    }
    uncovered = Uint32Array.from(scenSet);
    scenariosTotal = uncovered.length;
  }

  let candidates = null;
  let filteredOut = 0;

  if (useExactMode) {
    const allCands = generateBitmaskCombinations(nPrime, r);
    if (applyFilters && filters) {
      const valid = [];
      for (let i = 0; i < allCands.length; i++) {
        const ticket = maskToTicket(allCands[i], variablePool, fixedSorted);
        if (evaluateTicketFilters(ticket, gameId, filters, lastSet, false).passed) {
          valid.push(allCands[i]);
        } else {
          filteredOut++;
        }
      }
      if (valid.length === 0) {
        throw new Error(
          'Nenhuma combinação possível dentro das dezenas escolhidas passa pelos filtros estatísticos ativos. Relaxe os filtros ou amplie o conjunto selecionado.'
        );
      }
      candidates = Uint32Array.from(valid);
    } else {
      candidates = allCands;
    }
  }

  const chosenMasks = [];
  const chosenSet = new Set();
  let uncoveredLen = uncovered.length;
  let lastReport = performance.now();

  while (uncoveredLen > 0 && chosenMasks.length < maxTickets) {
    if (shouldCancel()) {
      return {
        cancelled: true,
        tickets: [],
        coveragePct: 0,
        exactProof: false,
        elapsedMs: 0
      };
    }

    let bestMask = -1;
    let bestGain = 0;

    if (useExactMode) {
      // Passo 1 com simetria perfeita (sem filtros): qualquer candidato tem ganho máximo igual
      if (chosenMasks.length === 0 && !applyFilters) {
        bestMask = candidates[0];
        bestGain = 1;
      } else {
        const candLen = candidates.length;
        const opsEstimate = candLen * uncoveredLen;
        const MAX_OPS_PER_STEP = 3_500_000;

        if (opsEstimate <= MAX_OPS_PER_STEP) {
          // Busca gulosa 100% exata sobre todos os candidatos
          for (let i = 0; i < candLen; i++) {
            const cMask = candidates[i];
            if (chosenSet.has(cMask)) continue;
            let gain = 0;
            for (let j = 0; j < uncoveredLen; j++) {
              if (popcount32(cMask & uncovered[j]) >= tPrime) gain++;
            }
            if (gain > bestGain) {
              bestGain = gain;
              bestMask = cMask;
            }
          }
        } else {
          // Amostragem estratificada determinística + sementes dos cenários não cobertos
          const sampleCount = Math.max(320, Math.min(candLen, Math.floor(MAX_OPS_PER_STEP / uncoveredLen)));
          const tried = new Set();

          // 1) Testa candidatos diretamente derivados de cenários ainda descobertos
          const seedTries = Math.min(80, uncoveredLen);
          for (let s = 0; s < seedTries; s++) {
            const sMask = uncovered[Math.floor((s * uncoveredLen) / seedTries)];
            const probe = r === mPrime ? sMask : candidateNearScenario(sMask, nPrime, r, mPrime);
            if (chosenSet.has(probe) || tried.has(probe)) continue;
            if (applyFilters && filters) {
              const t = maskToTicket(probe, variablePool, fixedSorted);
              if (!evaluateTicketFilters(t, gameId, filters, lastSet, false).passed) continue;
            }
            tried.add(probe);
            let gain = 0;
            for (let j = 0; j < uncoveredLen; j++) {
              if (popcount32(probe & uncovered[j]) >= tPrime) gain++;
            }
            if (gain > bestGain) {
              bestGain = gain;
              bestMask = probe;
            }
          }

          // 2) Completa com amostra aleatória dos candidatos válidos
          for (let s = 0; s < sampleCount; s++) {
            const cMask = candidates[Math.floor(Math.random() * candLen)];
            if (chosenSet.has(cMask) || tried.has(cMask)) continue;
            tried.add(cMask);
            let gain = 0;
            for (let j = 0; j < uncoveredLen; j++) {
              if (popcount32(cMask & uncovered[j]) >= tPrime) gain++;
            }
            if (gain > bestGain) {
              bestGain = gain;
              bestMask = cMask;
            }
          }
        }
      }
    } else {
      // Modo Alta Escala: gera pool dinâmico de candidatos ancorados em cenários descobertos + aleatórios
      const poolSize = Math.max(180, Math.min(700, Math.floor(2_800_000 / Math.max(1, uncoveredLen))));
      const evalList = [];
      const seenPool = new Set();

      let tries = 0;
      while (evalList.length < poolSize && tries < poolSize * 8) {
        tries++;
        let cMask;
        if (evalList.length < poolSize * 0.65) {
          const sMask = uncovered[Math.floor(Math.random() * uncoveredLen)];
          cMask = candidateNearScenario(sMask, nPrime, r, mPrime);
        } else {
          cMask = randomMask(nPrime, r);
        }
        if (chosenSet.has(cMask) || seenPool.has(cMask)) continue;
        seenPool.add(cMask);

        if (applyFilters && filters) {
          const t = maskToTicket(cMask, variablePool, fixedSorted);
          if (!evaluateTicketFilters(t, gameId, filters, lastSet, false).passed) {
            filteredOut++;
            continue;
          }
        }
        evalList.push(cMask);
      }

      for (let i = 0; i < evalList.length; i++) {
        const cMask = evalList[i];
        let gain = 0;
        for (let j = 0; j < uncoveredLen; j++) {
          if (popcount32(cMask & uncovered[j]) >= tPrime) gain++;
        }
        if (gain > bestGain) {
          bestGain = gain;
          bestMask = cMask;
        }
      }
    }

    if (bestMask === -1 || bestGain === 0) {
      break;
    }

    chosenMasks.push(bestMask);
    chosenSet.add(bestMask);

    // Compacta in-place o array `uncovered` removendo cenários cobertos por `bestMask`
    let writeIdx = 0;
    for (let j = 0; j < uncoveredLen; j++) {
      if (popcount32(bestMask & uncovered[j]) < tPrime) {
        uncovered[writeIdx++] = uncovered[j];
      }
    }
    uncoveredLen = writeIdx;

    const now = performance.now();
    if (now - lastReport > 65 || uncoveredLen === 0) {
      lastReport = now;
      const coveredCount = scenariosTotal - uncoveredLen;
      const covPct = (coveredCount / scenariosTotal) * 100;
      if (onProgress) {
        onProgress({
          pct: Math.min(99, Math.round(5 + covPct * 0.94)),
          generated: chosenMasks.length,
          coveragePct: +covPct.toFixed(2),
          message: `Cobertura Gulosa: ${chosenMasks.length} jogos • ${covPct.toFixed(1)}% dos cenários cobertos...`
        });
      }
      if (typeof WorkerGlobalScope === 'undefined') {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }

  const tickets = chosenMasks.map((m) => maskToTicket(m, variablePool, fixedSorted));
  let scenariosCovered = scenariosTotal - uncoveredLen;
  let coveragePct = +((scenariosCovered / scenariosTotal) * 100).toFixed(2);

  // No modo de alta escala, faz uma validação independente em 5.000 cenários novos
  if (!useExactMode && chosenMasks.length > 0) {
    const valSamples = 5000;
    let valHits = 0;
    for (let i = 0; i < valSamples; i++) {
      const sMask = randomMask(nPrime, mPrime);
      for (let k = 0; k < chosenMasks.length; k++) {
        if (popcount32(chosenMasks[k] & sMask) >= tPrime) {
          valHits++;
          break;
        }
      }
    }
    coveragePct = +((valHits / valSamples) * 100).toFixed(2);
  }

  return {
    cancelled: false,
    mode: 'reduzido',
    tickets,
    totalRaw: totalCandidatesBig > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(totalCandidatesBig),
    totalRawFormatted: totalCandidatesBig.toLocaleString('pt-BR'),
    scenariosTotal,
    scenariosCovered,
    coveragePct,
    exactProof: useExactMode && uncoveredLen === 0,
    filteredOut,
    elapsedMs: Math.round(performance.now() - start)
  };
}

/**
 * Dispatcher de fechamentos: usa Web Worker dedicado quando suportado,
 * com fallback automático em lotes assíncronos na thread principal (ex.: protocolo file://).
 */
export function runClosureTask(taskType, params, onProgress = () => {}) {
  let cancelled = false;
  let worker = null;

  const promise = new Promise((resolve, reject) => {
    const runFallback = async () => {
      try {
        const res =
          taskType === 'completo'
            ? await executeFullUnfolding(params, onProgress, () => cancelled)
            : await executeGreedySetCover(params, onProgress, () => cancelled);
        resolve(res);
      } catch (err) {
        reject(err);
      }
    };

    if (typeof Worker === 'undefined' || window.location.protocol === 'file:') {
      runFallback();
      return;
    }

    try {
      worker = new Worker(new URL('./combinatorics.worker.js', import.meta.url), {
        type: 'module'
      });

      worker.onmessage = (event) => {
        const msg = event.data;
        if (msg.type === 'progress') {
          onProgress(msg.payload);
        } else if (msg.type === 'done') {
          worker.terminate();
          worker = null;
          resolve(msg.payload);
        } else if (msg.type === 'error') {
          worker.terminate();
          worker = null;
          reject(new Error(msg.error || 'Erro no motor combinatório.'));
        }
      };

      worker.onerror = () => {
        if (worker) {
          worker.terminate();
          worker = null;
        }
        // Fallback gracioso caso o ambiente bloqueie module workers
        runFallback();
      };

      worker.postMessage({ taskType, params });
    } catch {
      runFallback();
    }
  });

  return {
    promise,
    cancel() {
      cancelled = true;
      if (worker) {
        worker.terminate();
        worker = null;
      }
    }
  };
}
