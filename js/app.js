/**
 * LotoMaster Analytics — Controlador Principal da Aplicação & PWA
 */

import { GAMES, cloneDefaultFilters, formatCurrency } from './config.js';
import { Storage } from './storage.js';
import { loadLotteryHistory, parseUploadedHistoryFile } from './api.js';
import { computeStatistics } from './stats.js';
import { getScaledHistoricalFilters } from './filters.js';
import {
  combinationsBigInt,
  singleTicketCost,
  generateFilteredGames,
  runClosureTask
} from './combinatorics.js';
import {
  showToast,
  openModal,
  exportTicketsToTxt,
  exportTicketsToCsv,
  renderGlobalChrome,
  renderDashboard,
  renderDashboardHeatmap,
  renderGeneratorModule,
  updateGeneratorCost,
  renderFilterCards,
  renderGeneratedTickets,
  renderClosureModule,
  renderClosureVolante,
  updateClosureMathPreview,
  renderClosureResults,
  renderCheckerModule
} from './ui.js';

const state = {
  gameId: Storage.getActiveGame(),
  activeTab: 'dashboard',
  draws: [],
  dataSource: 'mock',
  dataSourceLabel: 'Carregando...',
  stats: null,
  heatmapMode: 'freq',
  filters: {
    lotofacil: Storage.getFilters('lotofacil') || cloneDefaultFilters('lotofacil'),
    megasena: Storage.getFilters('megasena') || cloneDefaultFilters('megasena')
  },
  genBetSize: 15,
  generatedResult: null,
  closure: {
    selected: new Set(),
    fixed: new Set(),
    toolMode: 'select',
    mode: 'reduzido',
    betSize: 15,
    guaranteeIndex: 0,
    applyFilters: false,
    activeTask: null
  },
  closureResult: null,
  savedBatches: Storage.getSavedBatches(),
  selectedBatchId: null,
  checkerResultNumbers: [],
  checkerTierFilter: 'all'
};

let deferredPwaPrompt = null;

function initGameDefaults(gameId) {
  const game = GAMES[gameId];
  const savedK = Storage.getBetSize(gameId, game.drawSize);
  state.genBetSize = Math.max(game.minBet, Math.min(game.maxBet, savedK));
  state.generatedResult = null;
  state.closure.selected = new Set();
  state.closure.fixed = new Set();
  state.closure.betSize = game.drawSize;
  state.closure.guaranteeIndex = 0;
  state.closureResult = null;
  state.checkerTierFilter = 'all';

  // Pré-seleciona um exemplo inteligente no volante de fechamentos para experiência imediata
  const presetCount = gameId === 'lotofacil' ? 18 : 10;
  for (let n = 1; n <= presetCount; n++) {
    state.closure.selected.add(n);
  }
}

async function loadHistoryForActiveGame(forceNetwork = false) {
  const gameId = state.gameId;
  state.dataSourceLabel = 'Sincronizando...';
  renderGlobalChrome(state);

  const result = await loadLotteryHistory(gameId, { forceNetwork });
  state.draws = result.draws;
  state.dataSource = result.source;
  state.dataSourceLabel = result.sourceLabel;
  state.stats = computeStatistics(state.draws, gameId);

  // Atualiza automaticamente a conferência com o último concurso carregado se estiver vazia
  if (state.draws[0]) {
    state.checkerResultNumbers = [...state.draws[0].dezenas];
    const input = document.getElementById('checker-result-input');
    if (input) {
      input.value = state.draws[0].dezenas.map((n) => String(n).padStart(2, '0')).join(' ');
    }
  }

  renderAll();
  if (forceNetwork) {
    showToast(
      result.source === 'api'
        ? `Histórico de ${GAMES[gameId].name} atualizado via API (${result.draws.length} concursos).`
        : `API indisponível no momento. Usando ${result.sourceLabel}.`,
      result.source === 'api' ? 'success' : 'warning'
    );
  }
}

function renderAll() {
  renderGlobalChrome(state);
  renderDashboard(state);
  renderGeneratorModule(state, handleFilterChange);
  renderGeneratedTickets(state);
  renderClosureModule(state, handleToggleBall);
  renderClosureResults(state);
  renderCheckerModule(state, checkerHandlers);
}

function handleFilterChange(fullRerender = true) {
  Storage.saveFilters(state.gameId, state.filters[state.gameId]);
  if (fullRerender) {
    renderFilterCards(state, handleFilterChange);
  }
  updateClosureMathPreview(state);
  // Atualiza resumo de filtros no módulo de fechamentos
  const activeCount = Object.values(state.filters[state.gameId]).filter((x) => x && x.enabled).length;
  const el = document.getElementById('closure-filters-summary');
  if (el) {
    el.textContent =
      activeCount > 0
        ? `${activeCount} filtro(s) estatístico(s) ativo(s) no módulo Gerador`
        : 'Nenhum filtro estatístico ativo no momento';
  }
}

function handleToggleBall(num, asFixed = false) {
  const { selected, fixed, betSize } = state.closure;

  if (asFixed) {
    if (fixed.has(num)) {
      fixed.delete(num);
    } else {
      if (fixed.size >= betSize - 1) {
        showToast(`Máximo de ${betSize - 1} dezenas fixas para apostas de ${betSize} números.`, 'warning');
        return;
      }
      selected.add(num);
      fixed.add(num);
    }
  } else {
    if (selected.has(num)) {
      selected.delete(num);
      fixed.delete(num);
    } else {
      if (state.gameId === 'megasena' && selected.size >= 30) {
        showToast('Selecione até 30 dezenas no fechamento da Mega-Sena.', 'warning');
        return;
      }
      selected.add(num);
    }
  }

  renderClosureVolante(state, handleToggleBall);
  updateClosureMathPreview(state);
}

const checkerHandlers = {
  onSelectBatch(batchId) {
    state.selectedBatchId = batchId;
    state.checkerTierFilter = 'all';
    const batch = state.savedBatches.find((b) => b.id === batchId);
    if (batch && batch.gameId !== state.gameId) {
      switchGame(batch.gameId, false);
    } else {
      renderCheckerModule(state, checkerHandlers);
    }
  },
  onTierFilter(tier) {
    state.checkerTierFilter = tier;
    renderCheckerModule(state, checkerHandlers);
  }
};

async function switchGame(newGameId, clearSelectedBatch = true) {
  if (newGameId === state.gameId) return;
  if (state.closure.activeTask) {
    state.closure.activeTask.cancel();
    state.closure.activeTask = null;
    hideClosureProgress();
  }
  state.gameId = newGameId;
  Storage.setActiveGame(newGameId);
  initGameDefaults(newGameId);
  if (clearSelectedBatch) {
    const firstOfGame = state.savedBatches.find((b) => b.gameId === newGameId);
    state.selectedBatchId = firstOfGame ? firstOfGame.id : null;
  }
  await loadHistoryForActiveGame(false);
}

function switchTab(tab) {
  state.activeTab = tab;
  renderGlobalChrome(state);
  if (tab === 'dashboard') renderDashboard(state);
  if (tab === 'checker') renderCheckerModule(state, checkerHandlers);
}

function showClosureProgress(msg, pct = 5) {
  document.getElementById('closure-progress-box').classList.remove('hidden');
  document.getElementById('closure-progress-msg').textContent = msg;
  document.getElementById('closure-progress-bar').style.width = `${pct}%`;
  document.getElementById('btn-run-closure').disabled = true;
}

function hideClosureProgress() {
  document.getElementById('closure-progress-box').classList.add('hidden');
  document.getElementById('btn-run-closure').disabled = false;
}

async function handleRunClosure() {
  const game = GAMES[state.gameId];
  const selectedNumbers = Array.from(state.closure.selected).sort((a, b) => a - b);
  const fixedNumbers = Array.from(state.closure.fixed).sort((a, b) => a - b);
  const betSize = state.closure.betSize;
  const mode = state.closure.mode;

  if (selectedNumbers.length < betSize) {
    showToast(`Selecione pelo menos ${betSize} dezenas no volante.`, 'warning');
    return;
  }

  const varN = selectedNumbers.length - fixedNumbers.length;
  const varR = betSize - fixedNumbers.length;
  const rawBig = combinationsBigInt(varN, varR);

  // Confirmação de segurança caso Desdobramento Completo ultrapasse 500 jogos
  if (mode === 'completo' && rawBig > 500n) {
    const unitCost = singleTicketCost(state.gameId, betSize);
    const estCost = rawBig <= 1_000_000_000n ? formatCurrency(Number(rawBig) * unitCost) : 'valor elevado';
    const { confirmed } = await openModal({
      title: 'Confirmar Desdobramento Completo',
      body: `Você está prestes a gerar ${rawBig.toLocaleString('pt-BR')} combinações (custo estimado de ${estCost}). Acima de 500 jogos o processamento pode levar alguns segundos. Deseja continuar ou prefere cancelar e usar o Fechamento Reduzido?`,
      confirmText: 'Gerar Mesmo Assim'
    });
    if (!confirmed) return;
  }

  const guar = game.guarantees[state.closure.guaranteeIndex] || game.guarantees[0];
  const lastDrawNumbers = state.draws[0] ? state.draws[0].dezenas : null;

  showClosureProgress('Inicializando motor combinatório em Web Worker...', 4);

  const task = runClosureTask(
    mode,
    {
      gameId: state.gameId,
      selectedNumbers,
      fixedNumbers,
      betSize,
      guaranteeT: guar.t,
      conditionM: guar.m,
      applyFilters: state.closure.applyFilters,
      filters: state.filters[state.gameId],
      lastDrawNumbers
    },
    (prog) => {
      showClosureProgress(prog.message || 'Processando...', prog.pct || 10);
    }
  );

  state.closure.activeTask = task;

  try {
    const result = await task.promise;
    state.closure.activeTask = null;
    hideClosureProgress();

    if (result.cancelled) {
      showToast('Processamento cancelado pelo usuário.', 'info');
      return;
    }

    if (!result.tickets || result.tickets.length === 0) {
      showToast('Nenhum bilhete atendeu aos critérios/filtros escolhidos.', 'warning');
      return;
    }

    state.closureResult = {
      ...result,
      fixedNumbers
    };
    renderClosureResults(state);
    showToast(
      `Matriz gerada com sucesso: ${result.tickets.length.toLocaleString('pt-BR')} jogos em ${result.elapsedMs}ms!`,
      'success'
    );
  } catch (err) {
    state.closure.activeTask = null;
    hideClosureProgress();
    showToast(err.message || 'Erro ao gerar fechamento.', 'error');
  }
}

async function promptAndSaveBatch(gamesArray, modeLabel, defaultTitle) {
  if (!gamesArray || gamesArray.length === 0) {
    showToast('Não há jogos gerados para salvar.', 'warning');
    return;
  }
  const { confirmed, value } = await openModal({
    title: 'Salvar Lote em Meus Jogos',
    body: `Salvar ${gamesArray.length} bilhete(s) de ${GAMES[state.gameId].name} no LocalStorage para conferência automática e exportação.`,
    confirmText: 'Salvar Lote',
    showInput: true,
    defaultValue: defaultTitle
  });

  if (!confirmed) return;
  const saved = Storage.saveBatch({
    name: value || defaultTitle,
    gameId: state.gameId,
    mode: modeLabel,
    games: gamesArray
  });

  state.savedBatches = Storage.getSavedBatches();
  state.selectedBatchId = saved.id;
  renderGlobalChrome(state);
  renderCheckerModule(state, checkerHandlers);
  showToast(`Lote "${saved.name}" salvo com sucesso!`, 'success');
}

function parseManualResultString(text, gameId) {
  const game = GAMES[gameId];
  const tokens = text.match(/\d+/g) || [];
  const unique = Array.from(
    new Set(
      tokens
        .map((t) => parseInt(t, 10))
        .filter((n) => n >= 1 && n <= game.totalNumbers)
    )
  ).sort((a, b) => a - b);
  return unique;
}

function bindEvents() {
  // Navegação
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-nav')));
  });

  // Troca de modalidade
  document.querySelectorAll('[data-switch-game]').forEach((btn) => {
    btn.addEventListener('click', () => switchGame(btn.getAttribute('data-switch-game')));
  });

  // Sincronizar API
  ['btn-sync-api-sidebar', 'btn-sync-mobile', 'btn-dash-sync'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => loadHistoryForActiveGame(true));
  });

  // Upload CSV / JSON
  const fileInput = document.getElementById('history-file-input');
  ['btn-upload-sidebar', 'btn-upload-mobile', 'btn-dash-upload'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => fileInput.click());
  });

  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const draws = parseUploadedHistoryFile(text, file.name, state.gameId);
      state.draws = draws;
      state.dataSource = 'upload';
      state.dataSourceLabel = `Importado (${file.name})`;
      state.stats = computeStatistics(draws, state.gameId);
      if (draws[0]) {
        state.checkerResultNumbers = [...draws[0].dezenas];
        document.getElementById('checker-result-input').value = draws[0].dezenas
          .map((n) => String(n).padStart(2, '0'))
          .join(' ');
      }
      renderAll();
      showToast(`${draws.length} concurso(s) importado(s) com sucesso de "${file.name}"!`, 'success');
    } catch (err) {
      showToast(err.message || 'Erro ao ler o arquivo enviado.', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  // Heatmap toggle
  document.getElementById('heatmap-mode-freq').addEventListener('click', () => {
    state.heatmapMode = 'freq';
    renderDashboardHeatmap(state);
  });
  document.getElementById('heatmap-mode-delay').addEventListener('click', () => {
    state.heatmapMode = 'delay';
    renderDashboardHeatmap(state);
  });

  // MÓDULO 2: Gerador & Filtros
  document.getElementById('btn-apply-historical').addEventListener('click', () => {
    state.filters[state.gameId] = getScaledHistoricalFilters(state.gameId, state.genBetSize);
    handleFilterChange(true);
    showToast(
      `Padrão Histórico calibrado para ${GAMES[state.gameId].name} (${state.genBetSize} dezenas) aplicado!`,
      'success'
    );
  });

  document.getElementById('btn-toggle-all-filters').addEventListener('click', () => {
    const f = state.filters[state.gameId];
    const anyActive = Object.values(f).some((x) => x.enabled);
    Object.values(f).forEach((x) => {
      x.enabled = !anyActive;
    });
    handleFilterChange(true);
    showToast(!anyActive ? 'Todos os filtros ativados.' : 'Todos os filtros desativados.', 'info');
  });

  document.getElementById('gen-bet-size').addEventListener('change', (e) => {
    const k = parseInt(e.target.value, 10);
    state.genBetSize = k;
    Storage.saveBetSize(state.gameId, k);
    // Escala automaticamente os intervalos preservando quais filtros estão ligados/desligados
    state.filters[state.gameId] = getScaledHistoricalFilters(
      state.gameId,
      k,
      state.filters[state.gameId]
    );
    updateGeneratorCost(state);
    handleFilterChange(true);
  });

  document.getElementById('gen-quantity').addEventListener('input', () => {
    updateGeneratorCost(state);
  });

  document.getElementById('btn-generate-games').addEventListener('click', () => {
    const qty = Math.min(100, Math.max(1, parseInt(document.getElementById('gen-quantity').value, 10) || 10));
    document.getElementById('gen-quantity').value = String(qty);
    const lastDrawNumbers = state.draws[0] ? state.draws[0].dezenas : null;

    try {
      const res = generateFilteredGames({
        gameId: state.gameId,
        betSize: state.genBetSize,
        count: qty,
        filters: state.filters[state.gameId],
        lastDrawNumbers
      });
      state.generatedResult = res;
      renderGeneratedTickets(state);

      if (res.tickets.length === 0) {
        const blockerHint = res.topBlocker
          ? ` Filtro mais restritivo: "${res.topBlocker.label}" (${res.topBlocker.pct}% das rejeições).`
          : '';
        showToast(
          `Nenhum jogo passou em ${res.attempts.toLocaleString('pt-BR')} tentativas.${blockerHint} Ajuste esse intervalo para continuar.`,
          'warning'
        );
      } else if (res.tickets.length < qty) {
        const blockerHint = res.topBlocker
          ? ` Principal bloqueio: "${res.topBlocker.label}" (${res.topBlocker.pct}%).`
          : '';
        showToast(
          `Gerados ${res.tickets.length} de ${qty} jogos.${blockerHint}`,
          'warning'
        );
      } else {
        showToast(`${res.tickets.length} palpite(s) gerado(s) em ${res.elapsedMs}ms!`, 'success');
      }
    } catch (err) {
      showToast(err.message || 'Erro ao gerar palpites.', 'error');
    }
  });

  document.getElementById('btn-gen-save').addEventListener('click', () => {
    if (!state.generatedResult) return;
    const games = state.generatedResult.tickets.map((t) => t.dezenas);
    const stamp = new Date().toLocaleDateString('pt-BR');
    promptAndSaveBatch(games, 'Gerador Filtrado', `${GAMES[state.gameId].name} Filtrado (${stamp})`);
  });

  document.getElementById('btn-gen-txt').addEventListener('click', () => {
    if (!state.generatedResult) return;
    exportTicketsToTxt(state.generatedResult.tickets, `lotomaster_${state.gameId}_palpites.txt`);
  });

  document.getElementById('btn-gen-csv').addEventListener('click', () => {
    if (!state.generatedResult) return;
    exportTicketsToCsv(state.generatedResult.tickets, state.gameId, `lotomaster_${state.gameId}_palpites.csv`);
  });

  // MÓDULO 3: Fechamentos & Matrizes
  document.getElementById('volante-tool-select').addEventListener('click', () => {
    state.closure.toolMode = 'select';
    renderClosureModule(state, handleToggleBall);
  });

  document.getElementById('volante-tool-fix').addEventListener('click', () => {
    state.closure.toolMode = 'fix';
    renderClosureModule(state, handleToggleBall);
  });

  document.getElementById('btn-volante-clear').addEventListener('click', () => {
    state.closure.selected.clear();
    state.closure.fixed.clear();
    renderClosureVolante(state, handleToggleBall);
    updateClosureMathPreview(state);
  });

  document.getElementById('btn-volante-hot').addEventListener('click', () => {
    if (!state.stats) return;
    const targetN = state.gameId === 'lotofacil' ? 18 : 10;
    const sorted = [...state.stats.numberStats].sort((a, b) => b.freq - a.freq || a.delay - b.delay);
    state.closure.selected = new Set(sorted.slice(0, targetN).map((s) => s.num));
    state.closure.fixed.clear();
    renderClosureVolante(state, handleToggleBall);
    updateClosureMathPreview(state);
    showToast(`Selecionadas as ${targetN} dezenas mais quentes.`, 'info');
  });

  document.getElementById('btn-volante-random').addEventListener('click', () => {
    const game = GAMES[state.gameId];
    const targetN = state.gameId === 'lotofacil' ? 18 : 10;
    const nums = Array.from({ length: game.totalNumbers }, (_, i) => i + 1);
    for (let i = nums.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nums[i], nums[j]] = [nums[j], nums[i]];
    }
    state.closure.selected = new Set(nums.slice(0, targetN));
    state.closure.fixed.clear();
    renderClosureVolante(state, handleToggleBall);
    updateClosureMathPreview(state);
  });

  document.getElementById('closure-mode-reduzido').addEventListener('click', () => {
    state.closure.mode = 'reduzido';
    renderClosureModule(state, handleToggleBall);
  });

  document.getElementById('closure-mode-completo').addEventListener('click', () => {
    state.closure.mode = 'completo';
    renderClosureModule(state, handleToggleBall);
  });

  document.getElementById('closure-bet-size').addEventListener('change', (e) => {
    state.closure.betSize = parseInt(e.target.value, 10);
    // Se houver fixas demais para o novo k, ajusta
    if (state.closure.fixed.size >= state.closure.betSize) {
      state.closure.fixed.clear();
    }
    renderClosureVolante(state, handleToggleBall);
    updateClosureMathPreview(state);
  });

  document.getElementById('closure-guarantee').addEventListener('change', (e) => {
    state.closure.guaranteeIndex = parseInt(e.target.value, 10);
    updateClosureMathPreview(state);
  });

  document.getElementById('closure-apply-filters').addEventListener('change', (e) => {
    state.closure.applyFilters = e.target.checked;
  });

  document.getElementById('btn-run-closure').addEventListener('click', handleRunClosure);

  document.getElementById('btn-cancel-closure').addEventListener('click', () => {
    if (state.closure.activeTask) {
      state.closure.activeTask.cancel();
      state.closure.activeTask = null;
      hideClosureProgress();
    }
  });

  document.getElementById('btn-closure-save').addEventListener('click', () => {
    if (!state.closureResult) return;
    const modeLabel = state.closureResult.mode === 'completo' ? 'Desdobramento' : 'Matriz Reduzida';
    const defName = `${GAMES[state.gameId].name} ${modeLabel} (${state.closure.selected.size} dez)`;
    promptAndSaveBatch(state.closureResult.tickets, modeLabel, defName);
  });

  document.getElementById('btn-closure-txt').addEventListener('click', () => {
    if (!state.closureResult) return;
    exportTicketsToTxt(state.closureResult.tickets, `lotomaster_${state.gameId}_fechamento.txt`);
  });

  document.getElementById('btn-closure-csv').addEventListener('click', () => {
    if (!state.closureResult) return;
    exportTicketsToCsv(state.closureResult.tickets, state.gameId, `lotomaster_${state.gameId}_fechamento.csv`);
  });

  // MÓDULO 4: Conferidor & Meus Jogos
  document.getElementById('btn-checker-pull-latest').addEventListener('click', async () => {
    await loadHistoryForActiveGame(true);
    if (state.draws[0]) {
      state.checkerResultNumbers = [...state.draws[0].dezenas];
      document.getElementById('checker-result-input').value = state.draws[0].dezenas
        .map((n) => String(n).padStart(2, '0'))
        .join(' ');
      renderCheckerModule(state, checkerHandlers);
    }
  });

  document.getElementById('checker-history-select').addEventListener('change', (e) => {
    const idx = parseInt(e.target.value, 10);
    if (Number.isNaN(idx) || !state.draws[idx]) return;
    state.checkerResultNumbers = [...state.draws[idx].dezenas];
    document.getElementById('checker-result-input').value = state.draws[idx].dezenas
      .map((n) => String(n).padStart(2, '0'))
      .join(' ');
    state.checkerTierFilter = 'all';
    renderCheckerModule(state, checkerHandlers);
  });

  document.getElementById('btn-checker-apply').addEventListener('click', () => {
    const raw = document.getElementById('checker-result-input').value;
    const parsed = parseManualResultString(raw, state.gameId);
    if (parsed.length === 0) {
      showToast('Digite dezenas válidas para conferir.', 'warning');
      return;
    }
    state.checkerResultNumbers = parsed;
    state.checkerTierFilter = 'all';
    renderCheckerModule(state, checkerHandlers);
    showToast(`Conferência atualizada com ${parsed.length} dezenas.`, 'success');
  });

  document.getElementById('btn-checker-clear').addEventListener('click', () => {
    state.checkerResultNumbers = [];
    document.getElementById('checker-result-input').value = '';
    document.getElementById('checker-history-select').value = '';
    state.checkerTierFilter = 'all';
    renderCheckerModule(state, checkerHandlers);
  });

  document.getElementById('btn-batch-txt').addEventListener('click', () => {
    const batch = state.savedBatches.find((b) => b.id === state.selectedBatchId);
    if (!batch) return;
    exportTicketsToTxt(batch.games, `${batch.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`);
  });

  document.getElementById('btn-batch-csv').addEventListener('click', () => {
    const batch = state.savedBatches.find((b) => b.id === state.selectedBatchId);
    if (!batch) return;
    exportTicketsToCsv(batch.games, batch.gameId, `${batch.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.csv`);
  });

  document.getElementById('btn-batch-delete').addEventListener('click', async () => {
    const batch = state.savedBatches.find((b) => b.id === state.selectedBatchId);
    if (!batch) return;
    const { confirmed } = await openModal({
      title: 'Excluir Lote Salvo',
      body: `Deseja remover permanentemente o lote "${batch.name}" (${batch.games.length} jogos) do LocalStorage?`,
      confirmText: 'Excluir'
    });
    if (!confirmed) return;
    state.savedBatches = Storage.deleteBatch(batch.id);
    state.selectedBatchId = state.savedBatches[0]?.id || null;
    renderGlobalChrome(state);
    renderCheckerModule(state, checkerHandlers);
    showToast('Lote excluído.', 'info');
  });

  // Botão de Instalação PWA
  document.getElementById('btn-install-pwa').addEventListener('click', async () => {
    if (!deferredPwaPrompt) return;
    deferredPwaPrompt.prompt();
    const { outcome } = await deferredPwaPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('LotoMaster Analytics instalado como aplicativo!', 'success');
    }
    deferredPwaPrompt = null;
    document.getElementById('btn-install-pwa').classList.add('hidden');
  });
}

function registerPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const btn = document.getElementById('btn-install-pwa');
    if (btn) btn.classList.remove('hidden');
  });

  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Falha silenciosa em ambientes sem HTTPS/localhost
      });
    });
  }
}

async function bootstrap() {
  initGameDefaults(state.gameId);
  if (state.savedBatches.length > 0) {
    state.selectedBatchId = state.savedBatches[0].id;
  }
  bindEvents();
  registerPwa();
  await loadHistoryForActiveGame(false);
}

bootstrap();
