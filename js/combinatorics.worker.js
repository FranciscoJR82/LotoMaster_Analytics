/**
 * LotoMaster Analytics — Web Worker do Motor Combinatório
 * Executa Desdobramento Completo e Fechamento Matemático (Greedy Set Cover)
 * fora da thread principal para manter a interface 100% responsiva.
 */

import { executeFullUnfolding, executeGreedySetCover } from './combinatorics.js';

self.onmessage = async (event) => {
  const { taskType, params } = event.data;

  try {
    const onProgress = (payload) => {
      self.postMessage({ type: 'progress', payload });
    };

    const result =
      taskType === 'completo'
        ? await executeFullUnfolding(params, onProgress)
        : await executeGreedySetCover(params, onProgress);

    self.postMessage({ type: 'done', payload: result });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err?.message || 'Erro inesperado durante o processamento combinatório.'
    });
  }
};
