/**
 * LotoMaster Analytics — Motor Estatístico (Frequência, Atrasos, Tendências e Distribuições)
 */

import { GAMES } from './config.js';
import { analyzeTicket } from './filters.js';

/**
 * Calcula estatísticas completas sobre o histórico de sorteios (ordenado do mais recente para o mais antigo).
 * @param {Array<{concurso:number, data:string, dezenas:number[]}>} draws
 * @param {'lotofacil'|'megasena'} gameId
 */
export function computeStatistics(draws, gameId) {
  const game = GAMES[gameId];
  const totalDraws = draws.length;
  const N = game.totalNumbers;

  const freq = new Array(N + 1).fill(0);
  const currentDelay = new Array(N + 1).fill(totalDraws);
  const maxDelay = new Array(N + 1).fill(0);
  const lastSeenConcurso = new Array(N + 1).fill(null);

  // Calcula frequência e atraso atual (draws[0] = mais recente)
  for (let idx = 0; idx < totalDraws; idx++) {
    const d = draws[idx];
    for (const num of d.dezenas) {
      if (num >= 1 && num <= N) {
        freq[num]++;
        if (currentDelay[num] === totalDraws) {
          currentDelay[num] = idx;
          lastSeenConcurso[num] = d.concurso;
        }
      }
    }
  }

  // Calcula atraso máximo percorrendo do mais antigo para o mais recente
  const streak = new Array(N + 1).fill(0);
  for (let idx = totalDraws - 1; idx >= 0; idx--) {
    const present = new Set(draws[idx].dezenas);
    for (let num = 1; num <= N; num++) {
      if (present.has(num)) {
        streak[num] = 0;
      } else {
        streak[num]++;
        if (streak[num] > maxDelay[num]) maxDelay[num] = streak[num];
      }
    }
  }

  // Métricas por concurso
  const evenDistribution = new Map();
  const sumSeries = []; // cronológico (antigo -> recente)
  let totalSum = 0;
  let totalEven = 0;
  let totalMoldura = 0;
  let totalRepeats = 0;
  let repeatSamples = 0;

  for (let idx = 0; idx < totalDraws; idx++) {
    const prevDraw = idx + 1 < totalDraws ? draws[idx + 1].dezenas : null;
    const m = analyzeTicket(draws[idx].dezenas, gameId, prevDraw);

    const evenKey = `${m.even}P / ${m.odd}I`;
    evenDistribution.set(evenKey, (evenDistribution.get(evenKey) || 0) + 1);

    totalSum += m.sum;
    totalEven += m.even;
    totalMoldura += m.moldura;
    if (prevDraw) {
      totalRepeats += m.repeats;
      repeatSamples++;
    }

    sumSeries.push({
      concurso: draws[idx].concurso,
      data: draws[idx].data,
      sum: m.sum,
      even: m.even,
      odd: m.odd,
      moldura: m.moldura,
      repeats: prevDraw ? m.repeats : null
    });
  }

  // Ordena série cronologicamente (do mais antigo para o mais recente) para gráficos de tendência
  sumSeries.reverse();

  // Ordena distribuição de Pares/Ímpares por quantidade crescente de pares
  const sortedEvenDist = Array.from(evenDistribution.entries())
    .map(([label, count]) => ({
      label,
      even: parseInt(label.split('P')[0], 10),
      count,
      pct: totalDraws > 0 ? +((count / totalDraws) * 100).toFixed(1) : 0
    }))
    .sort((a, b) => a.even - b.even);

  // Ranking por dezena
  const numberStats = [];
  for (let num = 1; num <= N; num++) {
    numberStats.push({
      num,
      freq: freq[num],
      pct: totalDraws > 0 ? +((freq[num] / totalDraws) * 100).toFixed(1) : 0,
      delay: currentDelay[num],
      maxDelay: maxDelay[num],
      lastConcurso: lastSeenConcurso[num]
    });
  }

  const hottest = [...numberStats]
    .sort((a, b) => b.freq - a.freq || a.delay - b.delay || a.num - b.num)
    .slice(0, gameId === 'lotofacil' ? 6 : 8);

  const coldest = [...numberStats]
    .sort((a, b) => b.delay - a.delay || a.freq - b.freq || a.num - b.num)
    .slice(0, gameId === 'lotofacil' ? 6 : 8);

  const minFreq = Math.min(...numberStats.map((s) => s.freq));
  const maxFreq = Math.max(...numberStats.map((s) => s.freq));

  return {
    totalDraws,
    latestDraw: draws[0] || null,
    numberStats,
    hottest,
    coldest,
    minFreq,
    maxFreq,
    evenDistribution: sortedEvenDist,
    sumSeries,
    averages: {
      sum: totalDraws > 0 ? +(totalSum / totalDraws).toFixed(1) : 0,
      even: totalDraws > 0 ? +(totalEven / totalDraws).toFixed(1) : 0,
      moldura: totalDraws > 0 ? +(totalMoldura / totalDraws).toFixed(1) : 0,
      repeats: repeatSamples > 0 ? +(totalRepeats / repeatSamples).toFixed(1) : 0
    }
  };
}
