/**
 * LotoMaster Analytics — Persistência em LocalStorage
 */

const KEYS = {
  ACTIVE_GAME: 'lotomaster_active_game_v1',
  DRAWS_PREFIX: 'lotomaster_draws_v1_',
  LAST_DRAW_PREFIX: 'lotomaster_last_draw_v1_',
  SAVED_BATCHES: 'lotomaster_saved_batches_v1',
  FILTERS_PREFIX: 'lotomaster_filters_v1_',
  BET_SIZE_PREFIX: 'lotomaster_betsize_v1_'
};

function safeRead(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('LocalStorage write failed:', err);
    return false;
  }
}

export const Storage = {
  getActiveGame() {
    const g = safeRead(KEYS.ACTIVE_GAME, 'lotofacil');
    return g === 'megasena' ? 'megasena' : 'lotofacil';
  },

  setActiveGame(gameId) {
    safeWrite(KEYS.ACTIVE_GAME, gameId);
  },

  getDraws(gameId) {
    return safeRead(KEYS.DRAWS_PREFIX + gameId, null);
  },

  saveDraws(gameId, draws, source = 'cache') {
    if (!Array.isArray(draws) || draws.length === 0) return false;
    // Limit cache size to last 500 draws to stay well inside LocalStorage quota
    const trimmed = draws.slice(0, 500);
    const payload = {
      source,
      updatedAt: new Date().toISOString(),
      draws: trimmed
    };
    safeWrite(KEYS.DRAWS_PREFIX + gameId, payload);
    this.saveLastDraw(gameId, trimmed[0]);
    return true;
  },

  getLastDraw(gameId) {
    return safeRead(KEYS.LAST_DRAW_PREFIX + gameId, null);
  },

  saveLastDraw(gameId, draw) {
    if (!draw || !Array.isArray(draw.dezenas)) return false;
    return safeWrite(KEYS.LAST_DRAW_PREFIX + gameId, draw);
  },

  getFilters(gameId) {
    return safeRead(KEYS.FILTERS_PREFIX + gameId, null);
  },

  saveFilters(gameId, filters) {
    return safeWrite(KEYS.FILTERS_PREFIX + gameId, filters);
  },

  getBetSize(gameId, fallback) {
    const val = safeRead(KEYS.BET_SIZE_PREFIX + gameId, null);
    return Number.isInteger(val) ? val : fallback;
  },

  saveBetSize(gameId, k) {
    return safeWrite(KEYS.BET_SIZE_PREFIX + gameId, k);
  },

  getSavedBatches() {
    return safeRead(KEYS.SAVED_BATCHES, []);
  },

  saveBatch(batch) {
    const batches = this.getSavedBatches();
    const record = {
      id: batch.id || `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: batch.name || 'Lote sem nome',
      gameId: batch.gameId,
      mode: batch.mode || 'gerador',
      createdAt: batch.createdAt || new Date().toISOString(),
      meta: batch.meta || {},
      games: batch.games || []
    };
    batches.unshift(record);
    safeWrite(KEYS.SAVED_BATCHES, batches);
    return record;
  },

  deleteBatch(batchId) {
    const batches = this.getSavedBatches().filter((b) => b.id !== batchId);
    safeWrite(KEYS.SAVED_BATCHES, batches);
    return batches;
  },

  clearAllBatches() {
    safeWrite(KEYS.SAVED_BATCHES, []);
  }
};
