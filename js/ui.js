/**
 * LotoMaster Analytics — Camada de Interface (DOM, Gráficos Chart.js, Volantes e Exportação)
 */

import { GAMES, formatNumber, formatCurrency } from './config.js';
import { combinationsBigInt, singleTicketCost } from './combinatorics.js';
import { countActiveFilters, getScaledHistoricalFilters, getFilterBounds } from './filters.js';

let parityChart = null;
let sumChart = null;

/**
 * Exibe notificação toast flutuante
 */
export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const colors = {
    info: 'border-slate-600/80 bg-slate-900/95 text-slate-100',
    success: 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100',
    warning: 'border-amber-500/50 bg-amber-950/90 text-amber-100',
    error: 'border-rose-500/50 bg-rose-950/90 text-rose-100'
  };

  const el = document.createElement('div');
  el.className = `toast-item pointer-events-auto px-4 py-3 rounded-xl border shadow-xl text-xs font-medium backdrop-blur-md flex items-center justify-between gap-3 ${colors[type] || colors.info}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  container.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3800);
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Modal genérico de confirmação ou entrada de nome
 */
export function openModal({
  title,
  body,
  confirmText = 'Confirmar',
  showInput = false,
  defaultValue = ''
}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('app-modal');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const inputWrap = document.getElementById('modal-input-wrap');
    const inputEl = document.getElementById('modal-input');
    const btnCancel = document.getElementById('modal-cancel');
    const btnConfirm = document.getElementById('modal-confirm');

    titleEl.textContent = title;
    bodyEl.textContent = body;
    btnConfirm.textContent = confirmText;

    if (showInput) {
      inputWrap.classList.remove('hidden');
      inputEl.value = defaultValue;
    } else {
      inputWrap.classList.add('hidden');
      inputEl.value = '';
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (showInput) setTimeout(() => inputEl.focus(), 50);

    const cleanup = (result) => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      btnCancel.removeEventListener('click', onCancel);
      btnConfirm.removeEventListener('click', onConfirm);
      inputEl.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onCancel = () => cleanup({ confirmed: false, value: '' });
    const onConfirm = () => cleanup({ confirmed: true, value: inputEl.value.trim() });
    const onKey = (e) => {
      if (e.key === 'Enter') onConfirm();
      if (e.key === 'Escape') onCancel();
    };

    btnCancel.addEventListener('click', onCancel);
    btnConfirm.addEventListener('click', onConfirm);
    inputEl.addEventListener('keydown', onKey);
  });
}

/**
 * Exportação em TXT (um jogo por linha, dois dígitos)
 */
export function exportTicketsToTxt(tickets, filename = 'lotomaster_jogos.txt') {
  if (!tickets || tickets.length === 0) {
    showToast('Não há jogos para exportar.', 'warning');
    return;
  }
  const lines = tickets.map((t) => {
    const nums = Array.isArray(t) ? t : t.dezenas;
    return nums.map(formatNumber).join(' ');
  });
  downloadBlob(lines.join('\r\n'), filename, 'text/plain;charset=utf-8');
  showToast(`Arquivo TXT exportado (${tickets.length} jogos).`, 'success');
}

/**
 * Exportação em CSV compatível com Microsoft Excel (UTF-8 BOM + ponto e vírgula)
 */
export function exportTicketsToCsv(tickets, gameId, filename = 'lotomaster_jogos.csv') {
  if (!tickets || tickets.length === 0) {
    showToast('Não há jogos para exportar.', 'warning');
    return;
  }
  const maxCols = Math.max(...tickets.map((t) => (Array.isArray(t) ? t.length : t.dezenas.length)));
  const header = ['Jogo', ...Array.from({ length: maxCols }, (_, i) => `D${formatNumber(i + 1)}`), 'Soma', 'Pares', 'Impares'];
  const rows = [header.join(';')];

  tickets.forEach((t, idx) => {
    const nums = (Array.isArray(t) ? t : t.dezenas).slice().sort((a, b) => a - b);
    const sum = nums.reduce((a, b) => a + b, 0);
    const even = nums.filter((n) => n % 2 === 0).length;
    const odd = nums.length - even;
    const padded = Array.from({ length: maxCols }, (_, i) => (nums[i] != null ? formatNumber(nums[i]) : ''));
    rows.push([idx + 1, ...padded, sum, even, odd].join(';'));
  });

  // BOM UTF-8 para abertura perfeita no Excel em português
  const content = '\uFEFF' + rows.join('\r\n');
  downloadBlob(content, filename, 'text/csv;charset=utf-8');
  showToast(`Planilha CSV/Excel exportada (${tickets.length} jogos).`, 'success');
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Atualiza indicadores globais de tema e fonte de dados
 */
export function renderGlobalChrome(state) {
  const game = GAMES[state.gameId];
  document.documentElement.setAttribute('data-game', state.gameId);

  // Botões de modalidade (Desktop e Mobile)
  document.querySelectorAll('[data-switch-game]').forEach((btn) => {
    const g = btn.getAttribute('data-switch-game');
    btn.classList.remove('active-lf', 'active-ms', 'text-slate-400', 'hover:text-white');
    if (g === state.gameId) {
      btn.classList.add(g === 'lotofacil' ? 'active-lf' : 'active-ms');
    } else {
      btn.classList.add('text-slate-400', 'hover:text-white');
    }
  });

  // Navegação ativa
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const isActive = btn.getAttribute('data-nav') === state.activeTab;
    btn.classList.toggle('active', isActive);
    if (isActive && btn.classList.contains('mobile-nav-tab')) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });

  const sections = ['dashboard', 'generator', 'closures', 'checker'];
  sections.forEach((sec) => {
    const el = document.getElementById(`view-${sec}`);
    if (el) el.classList.toggle('hidden', sec !== state.activeTab);
  });

  // Fonte de dados
  const dot = document.getElementById('data-source-dot');
  const label = document.getElementById('data-source-label');
  const countLabel = document.getElementById('data-count-label');
  const mobileSource = document.getElementById('mobile-source-label');

  if (dot) {
    dot.className = `w-2 h-2 rounded-full ${
      state.dataSource === 'api'
        ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
        : state.dataSource === 'upload'
        ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]'
        : 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
    }`;
  }
  if (label) label.textContent = state.dataSourceLabel || '—';
  if (countLabel) countLabel.textContent = `${state.draws.length} concursos (${game.name})`;
  if (mobileSource) mobileSource.textContent = `${game.name} • ${state.draws.length} conc.`;

  // Badge de lotes salvos
  const badge = document.getElementById('sidebar-batches-badge');
  if (badge) badge.textContent = String(state.savedBatches.length);
}

/**
 * MÓDULO 1: Renderiza Painel Estatístico + Gráficos Chart.js + Mapa Térmico
 */
export function renderDashboard(state) {
  const game = GAMES[state.gameId];
  const stats = state.stats;
  if (!stats) return;

  document.getElementById('dash-game-badge').textContent = game.name;
  const latest = stats.latestDraw;
  document.getElementById('dash-latest-meta').textContent = latest
    ? `Concurso ${latest.concurso || '—'} • ${latest.data || '—'}`
    : 'Sem concurso carregado';

  const latestBalls = document.getElementById('dash-latest-balls');
  latestBalls.innerHTML = latest
    ? latest.dezenas.map((n) => `<span class="num-pill accent">${formatNumber(n)}</span>`).join('')
    : '<span class="text-xs text-slate-400">Nenhum resultado disponível</span>';

  // KPIs
  document.getElementById('kpi-draws-count').textContent = String(stats.totalDraws);
  document.getElementById('kpi-avg-sum').textContent = String(stats.averages.sum);
  document.getElementById('kpi-ideal-sum').textContent = `padrão: ${game.defaultFilters.sum.min} a ${game.defaultFilters.sum.max}`;
  document.getElementById('kpi-avg-even').textContent = `${stats.averages.even} P`;
  document.getElementById('kpi-avg-moldura').textContent = `moldura média: ${stats.averages.moldura}`;
  document.getElementById('kpi-avg-repeats').textContent = String(stats.averages.repeats);

  // Hot Numbers
  const hotEl = document.getElementById('dash-hot-list');
  hotEl.innerHTML = stats.hottest
    .map(
      (item) => `
      <div class="p-3 rounded-xl bg-slate-900/75 border border-slate-800/90 flex items-center gap-3">
        <span class="num-pill hot shrink-0">${formatNumber(item.num)}</span>
        <div class="min-w-0">
          <p class="text-xs font-bold text-white">${item.freq}x <span class="text-orange-400 font-semibold">(${item.pct}%)</span></p>
          <p class="text-[11px] text-slate-400 truncate">atraso: ${item.delay}</p>
        </div>
      </div>`
    )
    .join('');

  // Cold / Delayed Numbers
  const coldEl = document.getElementById('dash-cold-list');
  coldEl.innerHTML = stats.coldest
    .map(
      (item) => `
      <div class="p-3 rounded-xl bg-slate-900/75 border border-slate-800/90 flex items-center gap-3">
        <span class="num-pill cold shrink-0">${formatNumber(item.num)}</span>
        <div class="min-w-0">
          <p class="text-xs font-bold text-white">${item.delay} <span class="text-sky-400 font-semibold">conc.</span></p>
          <p class="text-[11px] text-slate-400 truncate">máx: ${item.maxDelay} • freq: ${item.freq}x</p>
        </div>
      </div>`
    )
    .join('');

  renderDashboardCharts(state);
  renderDashboardHeatmap(state);
}

export function renderDashboardHeatmap(state) {
  const game = GAMES[state.gameId];
  const stats = state.stats;
  if (!stats) return;

  const container = document.getElementById('dash-heatmap-grid');
  container.className = state.gameId === 'lotofacil' ? 'volante-grid-lf max-w-md mx-auto' : 'volante-grid-ms';

  const mode = state.heatmapMode || 'freq';
  const btnFreq = document.getElementById('heatmap-mode-freq');
  const btnDelay = document.getElementById('heatmap-mode-delay');
  if (btnFreq && btnDelay) {
    btnFreq.className = `px-3 py-1 rounded-md font-semibold ${mode === 'freq' ? 'accent-bg text-white' : 'text-slate-400 hover:text-white'}`;
    btnDelay.className = `px-3 py-1 rounded-md font-semibold ${mode === 'delay' ? 'accent-bg text-white' : 'text-slate-400 hover:text-white'}`;
  }

  const maxDelayVal = Math.max(1, ...stats.numberStats.map((s) => s.delay));
  const freqSpan = Math.max(1, stats.maxFreq - stats.minFreq);

  container.innerHTML = stats.numberStats
    .map((item) => {
      const intensity =
        mode === 'freq'
          ? (item.freq - stats.minFreq) / freqSpan
          : item.delay / maxDelayVal;
      const alpha = (0.1 + intensity * 0.55).toFixed(2);
      const bg =
        mode === 'freq'
          ? `rgba(${state.gameId === 'lotofacil' ? '139, 92, 246' : '16, 185, 129'}, ${alpha})`
          : `rgba(14, 165, 233, ${alpha})`;
      const subLabel = mode === 'freq' ? `${item.pct}%` : `${item.delay}a`;
      return `
        <div class="rounded-xl p-1.5 border border-slate-700/60 flex flex-col items-center justify-center text-center" style="background:${bg}" title="Dezena ${formatNumber(item.num)}: ${item.freq} sorteios (${item.pct}%), atraso atual ${item.delay}, atraso máx ${item.maxDelay}">
          <span class="text-xs sm:text-sm font-extrabold text-white leading-none">${formatNumber(item.num)}</span>
          <span class="text-[10px] text-slate-200/90 mt-0.5 font-medium">${subLabel}</span>
        </div>`;
    })
    .join('');
}

function renderDashboardCharts(state) {
  if (typeof Chart === 'undefined' || !state.stats) return;
  const game = GAMES[state.gameId];
  const stats = state.stats;
  const isLF = state.gameId === 'lotofacil';
  const primaryHex = isLF ? '#8b5cf6' : '#10b981';
  const primaryLight = isLF ? '#c084fc' : '#34d399';
  const primaryBg = isLF ? 'rgba(139, 92, 246, 0.55)' : 'rgba(16, 185, 129, 0.55)';
  const areaBg = isLF ? 'rgba(139, 92, 246, 0.16)' : 'rgba(16, 185, 129, 0.16)';

  // 1. Pares vs Ímpares Chart
  const parityCanvas = document.getElementById('chart-parity');
  if (parityCanvas) {
    if (parityChart) parityChart.destroy();
    parityChart = new Chart(parityCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: stats.evenDistribution.map((d) => d.label),
        datasets: [
          {
            label: 'Ocorrências',
            data: stats.evenDistribution.map((d) => d.count),
            backgroundColor: primaryBg,
            borderColor: primaryLight,
            borderWidth: 1.5,
            borderRadius: 8
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            borderColor: 'rgba(148, 163, 184, 0.25)',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => {
                const item = stats.evenDistribution[ctx.dataIndex];
                return ` ${item.count} concursos (${item.pct}%)`;
              }
            }
          }
        },
        scales: {
          x: {
            ticks: { color: '#94a3b8', font: { size: 11 } },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#94a3b8', precision: 0, font: { size: 11 } },
            grid: { color: 'rgba(148, 163, 184, 0.08)' }
          }
        }
      }
    });
  }

  // 2. Curva de Soma das Dezenas
  const sumCanvas = document.getElementById('chart-sum');
  if (sumCanvas) {
    if (sumChart) sumChart.destroy();
    const series = stats.sumSeries.slice(-30);
    const minIdeal = game.defaultFilters.sum.min;
    const maxIdeal = game.defaultFilters.sum.max;

    sumChart = new Chart(sumCanvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: series.map((s) => `#${s.concurso}`),
        datasets: [
          {
            label: 'Soma das Dezenas',
            data: series.map((s) => s.sum),
            borderColor: primaryLight,
            backgroundColor: areaBg,
            borderWidth: 2.2,
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: primaryHex,
            tension: 0.32,
            fill: true
          },
          {
            label: `Limite Sup. Ideal (${maxIdeal})`,
            data: series.map(() => maxIdeal),
            borderColor: 'rgba(248, 113, 113, 0.45)',
            borderDash: [5, 5],
            borderWidth: 1.2,
            pointRadius: 0,
            fill: false
          },
          {
            label: `Limite Inf. Ideal (${minIdeal})`,
            data: series.map(() => minIdeal),
            borderColor: 'rgba(56, 189, 248, 0.45)',
            borderDash: [5, 5],
            borderWidth: 1.2,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            labels: { color: '#cbd5e1', boxWidth: 12, font: { size: 11 } }
          },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            borderColor: 'rgba(148, 163, 184, 0.25)',
            borderWidth: 1
          }
        },
        scales: {
          x: {
            ticks: { color: '#94a3b8', maxTicksLimit: 8, font: { size: 10 } },
            grid: { display: false }
          },
          y: {
            ticks: { color: '#94a3b8', font: { size: 11 } },
            grid: { color: 'rgba(148, 163, 184, 0.08)' }
          }
        }
      }
    });
  }
}

/**
 * MÓDULO 2: Renderiza Controles e Cards de Filtros Estatísticos
 */
export function renderGeneratorModule(state, onFilterChange) {
  const game = GAMES[state.gameId];
  const betSelect = document.getElementById('gen-bet-size');

  // Popula dropdown de tamanho de aposta
  betSelect.innerHTML = '';
  for (let k = game.minBet; k <= game.maxBet; k++) {
    const opt = document.createElement('option');
    opt.value = String(k);
    const cost = singleTicketCost(state.gameId, k);
    opt.textContent = `${k} dezenas (${formatCurrency(cost)} / bilhete)`;
    if (k === state.genBetSize) opt.selected = true;
    betSelect.appendChild(opt);
  }

  updateGeneratorCost(state);
  renderFilterCards(state, onFilterChange);
}

export function updateGeneratorCost(state) {
  const game = GAMES[state.gameId];
  const qty = Math.max(1, parseInt(document.getElementById('gen-quantity').value, 10) || 1);
  const unit = singleTicketCost(state.gameId, state.genBetSize);
  document.getElementById('gen-cost-estimate').textContent = formatCurrency(unit * qty);

  const note = document.getElementById('gen-bet-size-note');
  if (note) {
    const isMultiple = state.genBetSize > game.drawSize;
    note.classList.toggle('hidden', !isMultiple);
    if (isMultiple) {
      note.textContent = `Padrões calibrados automaticamente para apostas de ${state.genBetSize} dezenas`;
    }
  }
}

export function renderFilterCards(state, onFilterChange) {
  const gameId = state.gameId;
  const k = state.genBetSize;
  const f = state.filters[gameId];
  const rec = getScaledHistoricalFilters(gameId, k);
  const bounds = getFilterBounds(gameId, k);
  const container = document.getElementById('filters-container');

  const activeCount = countActiveFilters(f);
  document.getElementById('gen-active-filter-count').textContent = `${activeCount} ativo${activeCount === 1 ? '' : 's'}`;

  const lastDrawText = state.draws[0]
    ? `Ref.: Conc. #${state.draws[0].concurso}`
    : 'Sem concurso salvo';

  const cards = [];

  if (gameId === 'lotofacil') {
    const rowColIdealLabel = k >= 17 ? 'Ideal 2–5' : 'Ideal 2–4';
    const rowColSubtitle =
      k >= 17
        ? `Apostas de ${k} dezenas permitem até 5 por eixo`
        : 'Evitar eixos com 0 ou 5 dezenas (ideal 2 a 4)';

    cards.push(
      buildRangeFilterCard({
        key: 'even',
        title: 'Pares e Ímpares',
        subtitle: `Quantidade de dezenas pares (${k} dez.)`,
        badge: `Padrão (${k} dez): ${rec.even.min} a ${rec.even.max}`,
        enabled: f.even.enabled,
        minVal: f.even.min,
        maxVal: f.even.max,
        absMin: bounds.evenMin,
        absMax: bounds.evenMax
      }),
      buildRangeFilterCard({
        key: 'repeats',
        title: 'Repetidas do Anterior',
        subtitle: `Dezenas presentes no último concurso (${lastDrawText})`,
        badge: `Padrão (${k} dez): ${rec.repeats.min} a ${rec.repeats.max}`,
        enabled: f.repeats.enabled,
        minVal: f.repeats.min,
        maxVal: f.repeats.max,
        absMin: bounds.repeatsMin,
        absMax: bounds.repeatsMax
      }),
      buildRangeFilterCard({
        key: 'moldura',
        title: 'Moldura e Centro',
        subtitle: '16 dezenas na moldura (borda 5x5) e 9 no centro',
        badge: `Padrão (${k} dez): ${rec.moldura.min} a ${rec.moldura.max}`,
        enabled: f.moldura.enabled,
        minVal: f.moldura.min,
        maxVal: f.moldura.max,
        absMin: bounds.molduraMin,
        absMax: bounds.molduraMax
      }),
      buildRangeFilterCard({
        key: 'sum',
        title: 'Soma das Dezenas',
        subtitle: `Média esperada: ${Math.round(k * 13)} (limites ${bounds.sumMin}–${bounds.sumMax})`,
        badge: `Padrão (${k} dez): ${rec.sum.min} a ${rec.sum.max}`,
        enabled: f.sum.enabled,
        minVal: f.sum.min,
        maxVal: f.sum.max,
        absMin: bounds.sumMin,
        absMax: bounds.sumMax
      }),
      buildRangeFilterCard({
        key: 'primes',
        title: 'Números Primos',
        subtitle: 'Conjunto {02, 03, 05, 07, 11, 13, 17, 19, 23}',
        badge: `Padrão (${k} dez): ${rec.primes.min} a ${rec.primes.max}`,
        enabled: f.primes.enabled,
        minVal: f.primes.min,
        maxVal: f.primes.max,
        absMin: bounds.primesMin,
        absMax: bounds.primesMax
      }),
      buildRangeFilterCard({
        key: 'fibonacci',
        title: 'Sequência de Fibonacci',
        subtitle: 'Conjunto {01, 02, 03, 05, 08, 13, 21}',
        badge: `Padrão (${k} dez): ${rec.fibonacci.min} a ${rec.fibonacci.max}`,
        enabled: f.fibonacci.enabled,
        minVal: f.fibonacci.min,
        maxVal: f.fibonacci.max,
        absMin: bounds.fibonacciMin,
        absMax: bounds.fibonacciMax
      }),
      buildRowColFilterCard({
        title: 'Linhas e Colunas (5x5)',
        subtitle: rowColSubtitle,
        badge: `Padrão (${k} dez): ${rec.rowCol.minRow}–${rec.rowCol.maxRow}`,
        f: f.rowCol,
        maxRowAxis: bounds.maxAxis,
        maxColAxis: bounds.maxAxis,
        showIdealShortcut: true,
        idealBtnLabel: `Aplicar ${rowColIdealLabel}`
      })
    );
  } else {
    cards.push(
      buildRangeFilterCard({
        key: 'even',
        title: 'Pares e Ímpares',
        subtitle: `Quantidade de dezenas pares (média ${(k / 2).toFixed(1).replace('.0', '')})`,
        badge: `Padrão (${k} dez): ${rec.even.min} a ${rec.even.max}`,
        enabled: f.even.enabled,
        minVal: f.even.min,
        maxVal: f.even.max,
        absMin: bounds.evenMin,
        absMax: bounds.evenMax
      }),
      buildRangeFilterCard({
        key: 'sum',
        title: 'Soma das Dezenas',
        subtitle: `Média esperada: ${Math.round(k * 30.5)} (limites ${bounds.sumMin}–${bounds.sumMax})`,
        badge: `Padrão (${k} dez): ${rec.sum.min} a ${rec.sum.max}`,
        enabled: f.sum.enabled,
        minVal: f.sum.min,
        maxVal: f.sum.max,
        absMin: bounds.sumMin,
        absMax: bounds.sumMax
      }),
      buildQuadrantsFilterCard(f.quadrants, rec.quadrants, bounds.maxPerQuadrant, k),
      buildRangeFilterCard({
        key: 'repeats',
        title: 'Repetidas do Anterior',
        subtitle: `Dezenas repetidas do último sorteio (${lastDrawText})`,
        badge: `Padrão (${k} dez): ${rec.repeats.min} a ${rec.repeats.max}`,
        enabled: f.repeats.enabled,
        minVal: f.repeats.min,
        maxVal: f.repeats.max,
        absMin: bounds.repeatsMin,
        absMax: bounds.repeatsMax
      }),
      buildConsecutiveFilterCard(f.consecutive, rec.consecutive, bounds.maxConsecutivePairs, k),
      buildRowColFilterCard({
        title: 'Linhas (6) e Colunas (10)',
        subtitle: 'Limita concentração excessiva em linhas ou colunas',
        badge: `Padrão (${k} dez): 0–${rec.rowCol.maxRow} L / 0–${rec.rowCol.maxCol} C`,
        f: f.rowCol,
        maxRowAxis: bounds.maxRow,
        maxColAxis: bounds.maxCol,
        showIdealShortcut: false
      }),
      buildRangeFilterCard({
        key: 'moldura',
        title: 'Moldura e Miolo',
        subtitle: '28 dezenas na borda do volante 6x10 e 32 no miolo',
        badge: `Padrão (${k} dez): ${rec.moldura.min} a ${rec.moldura.max}`,
        enabled: f.moldura.enabled,
        minVal: f.moldura.min,
        maxVal: f.moldura.max,
        absMin: bounds.molduraMin,
        absMax: bounds.molduraMax
      })
    );
  }

  container.innerHTML = cards.join('');

  // Bind listeners de toggles, sliders e inputs numéricos
  container.querySelectorAll('[data-filter-toggle]').forEach((input) => {
    input.addEventListener('change', (e) => {
      const key = e.target.getAttribute('data-filter-toggle');
      f[key].enabled = e.target.checked;
      onFilterChange();
    });
  });

  container.querySelectorAll('[data-filter-field]').forEach((input) => {
    input.addEventListener('input', (e) => {
      const [key, field] = e.target.getAttribute('data-filter-field').split('.');
      if (e.target.type === 'checkbox') {
        f[key][field] = e.target.checked;
      } else {
        const val = parseInt(e.target.value, 10);
        if (!Number.isNaN(val)) {
          f[key][field] = val;
          // Sincroniza slider <-> input numérico irmão
          container
            .querySelectorAll(`[data-filter-field="${key}.${field}"]`)
            .forEach((el) => {
              if (el !== e.target) el.value = String(val);
            });
        }
      }
      onFilterChange(false);
    });
  });

  // Atalho "Ideal 2–4" / "Ideal 2–5" da Lotofácil
  const idealBtn = container.querySelector('#btn-lf-rowcol-ideal');
  if (idealBtn) {
    idealBtn.addEventListener('click', () => {
      const maxAxis = k >= 17 ? 5 : 4;
      f.rowCol.enabled = true;
      f.rowCol.minRow = 2;
      f.rowCol.maxRow = maxAxis;
      f.rowCol.minCol = 2;
      f.rowCol.maxCol = maxAxis;
      onFilterChange(true);
    });
  }
}

function buildRangeFilterCard({ key, title, subtitle, badge, enabled, minVal, maxVal, absMin, absMax }) {
  return `
    <div class="glass-card filter-card p-4 space-y-3 ${enabled ? '' : 'disabled'}">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h4 class="text-sm font-bold text-white">${title}</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">${subtitle}</p>
        </div>
        <label class="toggle-switch shrink-0">
          <input type="checkbox" data-filter-toggle="${key}" ${enabled ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="space-y-2.5 pt-1">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Mínimo</label>
            <input type="number" data-filter-field="${key}.min" min="${absMin}" max="${absMax}" value="${minVal}" class="w-full px-2.5 py-1.5 text-xs font-bold" />
            <input type="range" data-filter-field="${key}.min" min="${absMin}" max="${absMax}" value="${minVal}" class="w-full mt-1.5" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máximo</label>
            <input type="number" data-filter-field="${key}.max" min="${absMin}" max="${absMax}" value="${maxVal}" class="w-full px-2.5 py-1.5 text-xs font-bold" />
            <input type="range" data-filter-field="${key}.max" min="${absMin}" max="${absMax}" value="${maxVal}" class="w-full mt-1.5" />
          </div>
        </div>
        <div class="flex justify-end">
          <span class="text-[10px] font-semibold accent-text">${badge}</span>
        </div>
      </div>
    </div>`;
}

function buildRowColFilterCard({
  title,
  subtitle,
  badge,
  f,
  maxRowAxis,
  maxColAxis,
  showIdealShortcut,
  idealBtnLabel = 'Aplicar Ideal 2–4'
}) {
  return `
    <div class="glass-card filter-card p-4 space-y-3 ${f.enabled ? '' : 'disabled'}">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h4 class="text-sm font-bold text-white">${title}</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">${subtitle}</p>
        </div>
        <label class="toggle-switch shrink-0">
          <input type="checkbox" data-filter-toggle="rowCol" ${f.enabled ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="grid grid-cols-2 gap-2.5 text-xs pt-1">
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Mín / Linha</label>
          <input type="number" data-filter-field="rowCol.minRow" min="0" max="${maxRowAxis}" value="${f.minRow}" class="w-full px-2.5 py-1.5 font-bold" />
        </div>
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máx / Linha</label>
          <input type="number" data-filter-field="rowCol.maxRow" min="1" max="${maxRowAxis}" value="${f.maxRow}" class="w-full px-2.5 py-1.5 font-bold" />
        </div>
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Mín / Coluna</label>
          <input type="number" data-filter-field="rowCol.minCol" min="0" max="${maxColAxis}" value="${f.minCol}" class="w-full px-2.5 py-1.5 font-bold" />
        </div>
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máx / Coluna</label>
          <input type="number" data-filter-field="rowCol.maxCol" min="1" max="${maxColAxis}" value="${f.maxCol}" class="w-full px-2.5 py-1.5 font-bold" />
        </div>
      </div>
      <div class="flex items-center justify-between gap-2">
        ${
          showIdealShortcut
            ? `<button type="button" id="btn-lf-rowcol-ideal" class="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-purple-300 font-semibold border border-purple-500/30">${idealBtnLabel}</button>`
            : '<span></span>'
        }
        <span class="text-[10px] font-semibold accent-text">${badge}</span>
      </div>
    </div>`;
}

function buildQuadrantsFilterCard(q, rec, maxAllowed, k) {
  return `
    <div class="glass-card filter-card p-4 space-y-3 ${q.enabled ? '' : 'disabled'}">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h4 class="text-sm font-bold text-white">Quadrantes (Cruz 6x10)</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">4 blocos de 15 dezenas (Q1..Q4)</p>
        </div>
        <label class="toggle-switch shrink-0">
          <input type="checkbox" data-filter-toggle="quadrants" ${q.enabled ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="grid grid-cols-3 gap-2 text-xs pt-1">
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Mín Q</label>
          <input type="number" data-filter-field="quadrants.minOccupied" min="1" max="4" value="${q.minOccupied}" class="w-full px-2 py-1.5 font-bold" />
        </div>
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máx Q</label>
          <input type="number" data-filter-field="quadrants.maxOccupied" min="1" max="4" value="${q.maxOccupied}" class="w-full px-2 py-1.5 font-bold" />
        </div>
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máx/Quad</label>
          <input type="number" data-filter-field="quadrants.maxPerQuadrant" min="1" max="${maxAllowed}" value="${q.maxPerQuadrant}" class="w-full px-2 py-1.5 font-bold" />
        </div>
      </div>
      <div class="flex justify-end">
        <span class="text-[10px] font-semibold accent-text">Padrão (${k} dez): ${rec.minOccupied}–${rec.maxOccupied} quad, máx ${rec.maxPerQuadrant}/quad</span>
      </div>
    </div>`;
}

function buildConsecutiveFilterCard(c, rec, maxPairsLimit, k) {
  return `
    <div class="glass-card filter-card p-4 space-y-3 ${c.enabled ? '' : 'disabled'}">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h4 class="text-sm font-bold text-white">Sequências Consecutivas</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">Limita pares seguidos e controla trincas/quadras</p>
        </div>
        <label class="toggle-switch shrink-0">
          <input type="checkbox" data-filter-toggle="consecutive" ${c.enabled ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="space-y-2.5 pt-1">
        <div>
          <label class="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Máximo de pares consecutivos</label>
          <div class="flex items-center gap-3">
            <input type="range" data-filter-field="consecutive.maxPairs" min="0" max="${maxPairsLimit}" value="${c.maxPairs}" class="flex-1" />
            <input type="number" data-filter-field="consecutive.maxPairs" min="0" max="${maxPairsLimit}" value="${c.maxPairs}" class="w-16 px-2 py-1 text-xs font-bold text-center" />
          </div>
        </div>
        <label class="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input type="checkbox" data-filter-field="consecutive.blockTriples" ${c.blockTriples ? 'checked' : ''} class="rounded accent-emerald-500" />
          Bloquear trincas (3+) e quadras seguidas
        </label>
        <div class="flex justify-end">
          <span class="text-[10px] font-semibold accent-text">Padrão (${k} dez): máx ${rec.maxPairs} par${rec.maxPairs === 1 ? '' : 'es'}${rec.blockTriples ? ' • sem trincas' : ''}</span>
        </div>
      </div>
    </div>`;
}

/**
 * Renderiza lista de palpites gerados no Módulo 2
 */
export function renderGeneratedTickets(state) {
  const card = document.getElementById('gen-results-card');
  const list = document.getElementById('gen-results-list');
  const meta = document.getElementById('gen-results-meta');
  const result = state.generatedResult;

  if (!result || !result.tickets || result.tickets.length === 0) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  const unitCost = singleTicketCost(state.gameId, result.tickets[0].dezenas.length);
  meta.textContent = `${result.tickets.length} jogo(s) gerado(s) em ${result.elapsedMs}ms (${result.attempts.toLocaleString('pt-BR')} combinações avaliadas) • Custo estimado: ${formatCurrency(unitCost * result.tickets.length)}`;

  list.innerHTML = result.tickets
    .map((item, idx) => {
      const m = item.metrics;
      const pills = item.dezenas
        .map((n) => `<span class="num-pill accent">${formatNumber(n)}</span>`)
        .join('');
      const extraBadges =
        state.gameId === 'lotofacil'
          ? `<span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Primos: ${m.primes}</span>
             <span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Fib: ${m.fibonacci}</span>`
          : `<span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Quad: ${m.occupiedQuadrants}/4</span>
             <span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Consec: ${m.consecutivePairs}</span>`;

      return `
        <div class="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800/90 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-extrabold text-slate-400">JOGO #${formatNumber(idx + 1)}</span>
            <div class="flex flex-wrap gap-1.5 text-[10px] font-semibold">
              <span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-200">${m.even}P / ${m.odd}I</span>
              <span class="px-2 py-0.5 rounded bg-slate-800/90 accent-text">Soma: ${m.sum}</span>
              <span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Mold: ${m.moldura}</span>
              ${m.hasLastDraw ? `<span class="px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">Rep: ${m.repeats}</span>` : ''}
              ${extraBadges}
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">${pills}</div>
        </div>`;
    })
    .join('');
}

/**
 * MÓDULO 3: Renderiza Volante Interativo e Controles de Fechamento
 */
export function renderClosureModule(state, onToggleBall) {
  const game = GAMES[state.gameId];

  // Bet size dropdown
  const betSelect = document.getElementById('closure-bet-size');
  betSelect.innerHTML = '';
  for (let k = game.minBet; k <= game.maxBet; k++) {
    const opt = document.createElement('option');
    opt.value = String(k);
    opt.textContent = `${k} dezenas (${formatCurrency(singleTicketCost(state.gameId, k))} / jogo)`;
    if (k === state.closure.betSize) opt.selected = true;
    betSelect.appendChild(opt);
  }

  // Guarantee dropdown
  const guarSelect = document.getElementById('closure-guarantee');
  guarSelect.innerHTML = '';
  game.guarantees.forEach((g, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = g.label;
    if (idx === state.closure.guaranteeIndex) opt.selected = true;
    guarSelect.appendChild(opt);
  });

  // Quadrant hint for Mega-Sena
  document.getElementById('closure-quad-hint').classList.toggle('hidden', state.gameId !== 'megasena');

  // Tool mode buttons
  const toolSelect = document.getElementById('volante-tool-select');
  const toolFix = document.getElementById('volante-tool-fix');
  const isFixTool = state.closure.toolMode === 'fix';
  toolSelect.className = `px-3 py-1.5 rounded-lg font-bold ${!isFixTool ? 'accent-bg text-white' : 'text-slate-400 hover:text-white'}`;
  toolFix.className = `px-3 py-1.5 rounded-lg font-bold ${isFixTool ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-amber-300'}`;

  // Mode buttons (Reduzido vs Completo)
  const btnRed = document.getElementById('closure-mode-reduzido');
  const btnComp = document.getElementById('closure-mode-completo');
  const isRed = state.closure.mode === 'reduzido';
  btnRed.className = `py-2 px-3 rounded-lg text-xs font-bold transition ${isRed ? 'accent-bg text-white' : 'text-slate-400 hover:text-white'}`;
  btnComp.className = `py-2 px-3 rounded-lg text-xs font-bold transition ${!isRed ? 'accent-bg text-white' : 'text-slate-400 hover:text-white'}`;
  document.getElementById('closure-guarantee-group').classList.toggle('hidden', !isRed);

  // Filters summary
  const activeCount = countActiveFilters(state.filters[state.gameId]);
  document.getElementById('closure-filters-summary').textContent =
    activeCount > 0
      ? `${activeCount} filtro(s) estatístico(s) ativo(s) no módulo Gerador`
      : 'Nenhum filtro estatístico ativo no momento';
  document.getElementById('closure-apply-filters').checked = state.closure.applyFilters;

  // Volante grid
  renderClosureVolante(state, onToggleBall);
  updateClosureMathPreview(state);
}

export function renderClosureVolante(state, onToggleBall) {
  const game = GAMES[state.gameId];
  const grid = document.getElementById('closure-volante-grid');
  grid.className = state.gameId === 'lotofacil' ? 'volante-grid-lf max-w-md mx-auto' : 'volante-grid-ms';

  const selectedSet = state.closure.selected;
  const fixedSet = state.closure.fixed;

  const ballsHtml = [];
  for (let n = 1; n <= game.totalNumbers; n++) {
    const isFixed = fixedSet.has(n);
    const isSelected = selectedSet.has(n);
    let extraClass = '';
    if (state.gameId === 'megasena') {
      const r = Math.floor((n - 1) / 10);
      const c = (n - 1) % 10;
      if (c === 4) extraClass += ' quadrant-divider-right';
      if (r === 2) extraClass += ' quadrant-divider-bottom';
    }
    const cls = isFixed ? 'fixed' : isSelected ? 'selected' : '';
    ballsHtml.push(
      `<button type="button" data-ball="${n}" class="volante-ball text-sm sm:text-base ${cls}${extraClass}">${formatNumber(n)}</button>`
    );
  }
  grid.innerHTML = ballsHtml.join('');

  grid.querySelectorAll('[data-ball]').forEach((btn) => {
    const num = parseInt(btn.getAttribute('data-ball'), 10);
    btn.addEventListener('click', (e) => {
      const asFixed = e.shiftKey || state.closure.toolMode === 'fix';
      onToggleBall(num, asFixed);
    });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      onToggleBall(num, true);
    });
  });
}

export function updateClosureMathPreview(state) {
  const game = GAMES[state.gameId];
  const N = state.closure.selected.size;
  const F = state.closure.fixed.size;
  const k = state.closure.betSize;

  document.getElementById('closure-count-n').textContent = String(N);
  document.getElementById('closure-count-f').textContent = String(F);

  const guar = game.guarantees[state.closure.guaranteeIndex] || game.guarantees[0];
  const explainer = document.getElementById('closure-guarantee-explainer');
  if (explainer) {
    explainer.textContent =
      F > 0
        ? `Acertando as ${F} fixa(s) + ${Math.max(0, guar.m - F)} entre as ${Math.max(0, N - F)} variáveis, garante pelo menos ${guar.t} pontos.`
        : `Se ${guar.m} dezenas sorteadas estiverem dentro das ${N} escolhidas, garante pelo menos ${guar.t} pontos.`;
  }

  const varN = N - F;
  const varR = k - F;
  const rawCombosEl = document.getElementById('closure-raw-combos');
  const rawCostEl = document.getElementById('closure-raw-cost');
  const warnBox = document.getElementById('closure-safety-warning');
  const warnText = document.getElementById('closure-safety-text');
  const btnRun = document.getElementById('btn-run-closure');

  if (N < k || F > k) {
    rawCombosEl.textContent = `Selecione ao menos ${k} dezenas`;
    rawCostEl.textContent = '—';
    warnBox.classList.add('hidden');
    btnRun.disabled = true;
    return;
  }

  btnRun.disabled = false;
  const rawBig = combinationsBigInt(varN, varR);
  rawCombosEl.textContent = rawBig.toLocaleString('pt-BR');

  const unitCost = singleTicketCost(state.gameId, k);
  if (rawBig <= 1_000_000_000n) {
    rawCostEl.textContent = formatCurrency(Number(rawBig) * unitCost);
  } else {
    rawCostEl.textContent = 'Acima de R$ 1 bilhão';
  }

  // Aviso de segurança quando Desdobramento Completo > 500 jogos
  if (state.closure.mode === 'completo' && rawBig > 500n) {
    warnBox.classList.remove('hidden');
    const estCost = rawBig <= 1_000_000_000n ? formatCurrency(Number(rawBig) * unitCost) : 'valor muito elevado';
    warnText.textContent = `Este desdobramento completo gera ${rawBig.toLocaleString('pt-BR')} jogos (custo estimado: ${estCost}). Para evitar sobrecarga, recomendamos o modo Fechamento Reduzido.`;
  } else {
    warnBox.classList.add('hidden');
  }
}

export function renderClosureResults(state, limit = 150) {
  const card = document.getElementById('closure-results-card');
  const list = document.getElementById('closure-results-list');
  const res = state.closureResult;

  if (!res || !res.tickets || res.tickets.length === 0) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  const fixedSet = new Set(res.fixedNumbers || []);
  const unitCost = singleTicketCost(state.gameId, res.tickets[0].length);
  const totalCost = unitCost * res.tickets.length;

  document.getElementById('closure-results-subtitle').textContent =
    `${res.mode === 'completo' ? 'Desdobramento Completo' : 'Matriz Reduzida (Greedy Set Cover)'} • Processado em ${res.elapsedMs}ms${res.filteredOut > 0 ? ` • ${res.filteredOut.toLocaleString('pt-BR')} combinações filtradas` : ''}`;

  document.getElementById('res-closure-count').textContent = res.tickets.length.toLocaleString('pt-BR');
  document.getElementById('res-closure-coverage').textContent =
    res.coveragePct != null
      ? `${res.coveragePct}%${res.exactProof ? ' (Exata)' : ''}`
      : 'Filtrada';

  const rawNum = res.totalRaw;
  if (rawNum && rawNum > 0) {
    const economy = Math.max(0, (1 - res.tickets.length / rawNum) * 100);
    document.getElementById('res-closure-economy').textContent = `-${economy.toFixed(1)}%`;
  } else {
    document.getElementById('res-closure-economy').textContent = 'Alta Redução';
  }
  document.getElementById('res-closure-cost').textContent = formatCurrency(totalCost);

  const visible = res.tickets.slice(0, limit);
  let html = visible
    .map((ticket, idx) => {
      const pills = ticket
        .map((n) => `<span class="num-pill ${fixedSet.has(n) ? 'fixed' : 'accent'}">${formatNumber(n)}</span>`)
        .join('');
      return `
        <div class="p-3 rounded-xl bg-slate-900/75 border border-slate-800/90 flex flex-wrap items-center gap-2">
          <span class="text-[11px] font-bold text-slate-400 w-12 shrink-0">#${String(idx + 1).padStart(3, '0')}</span>
          <div class="flex flex-wrap gap-1.5 flex-1">${pills}</div>
        </div>`;
    })
    .join('');

  if (res.tickets.length > limit) {
    html += `
      <div class="text-center pt-2">
        <button id="btn-closure-load-more" class="btn-secondary px-4 py-2 rounded-xl text-xs font-bold">
          Mostrar mais jogos (exibindo ${limit} de ${res.tickets.length.toLocaleString('pt-BR')})
        </button>
      </div>`;
  }

  list.innerHTML = html;

  const moreBtn = document.getElementById('btn-closure-load-more');
  if (moreBtn) {
    moreBtn.addEventListener('click', () => renderClosureResults(state, limit + 200));
  }
}

/**
 * MÓDULO 4: Renderiza Meus Jogos & Conferidor Automático
 */
export function renderCheckerModule(state, handlers) {
  const game = GAMES[state.gameId];

  // Dropdown de concursos do histórico
  const histSel = document.getElementById('checker-history-select');
  histSel.innerHTML = '<option value="">Escolher do histórico...</option>';
  state.draws.slice(0, 40).forEach((d, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `Conc. #${d.concurso} (${d.data})`;
    histSel.appendChild(opt);
  });

  // Placeholder dinâmico
  const resultInput = document.getElementById('checker-result-input');
  resultInput.placeholder =
    state.gameId === 'lotofacil'
      ? 'Ex.: 01 02 04 05 07 09 11 13 14 16 18 20 21 23 25'
      : 'Ex.: 04 13 22 35 44 58';

  // Exibe dezenas ativas da conferência
  const activeDrawDisplay = document.getElementById('checker-active-draw-display');
  if (state.checkerResultNumbers.length > 0) {
    activeDrawDisplay.innerHTML =
      `<span class="text-[11px] font-semibold text-slate-400 mr-1">Conferindo contra (${state.checkerResultNumbers.length} dezenas):</span>` +
      state.checkerResultNumbers
        .map((n) => `<span class="num-pill accent">${formatNumber(n)}</span>`)
        .join('');
  } else {
    activeDrawDisplay.innerHTML =
      '<span class="text-xs text-slate-400">Nenhum resultado aplicado ainda. Clique em "Puxar Último Concurso" ou digite as dezenas acima.</span>';
  }

  // Lista de lotes salvos
  const batches = state.savedBatches;
  document.getElementById('batches-count-text').textContent = `${batches.length} lote${batches.length === 1 ? '' : 's'}`;
  const batchesEl = document.getElementById('saved-batches-list');

  if (batches.length === 0) {
    batchesEl.innerHTML =
      '<div class="p-4 rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400 text-center">Nenhum lote salvo no LocalStorage ainda.</div>';
  } else {
    batchesEl.innerHTML = batches
      .map((b) => {
        const isSelected = b.id === state.selectedBatchId;
        const g = GAMES[b.gameId] || GAMES.lotofacil;
        const badgeColor =
          b.gameId === 'lotofacil'
            ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
        const dt = new Date(b.createdAt).toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        });

        return `
          <button type="button" data-select-batch="${b.id}" class="w-full text-left p-3.5 rounded-xl border transition ${
            isSelected
              ? 'accent-soft-bg border-slate-500/60'
              : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
          }">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-white truncate">${escapeHtml(b.name)}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${badgeColor}">${g.shortName}</span>
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
              <span>${b.games.length} jogo${b.games.length === 1 ? '' : 's'} • ${escapeHtml(b.mode)}</span>
              <span>${dt}</span>
            </div>
          </button>`;
      })
      .join('');

    batchesEl.querySelectorAll('[data-select-batch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handlers.onSelectBatch(btn.getAttribute('data-select-batch'));
      });
    });
  }

  // Detalhe do lote selecionado + conferência
  const emptyState = document.getElementById('checker-empty-state');
  const detail = document.getElementById('checker-batch-detail');
  const batch = batches.find((b) => b.id === state.selectedBatchId);

  if (!batch) {
    emptyState.classList.remove('hidden');
    detail.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  detail.classList.remove('hidden');

  const batchGame = GAMES[batch.gameId] || game;
  document.getElementById('checker-batch-title').textContent = batch.name;
  document.getElementById('checker-batch-meta').textContent = `${batchGame.name} • ${batch.games.length} bilhete(s) • Salvo em ${new Date(batch.createdAt).toLocaleString('pt-BR')}`;

  const resultSet = new Set(state.checkerResultNumbers);
  const hasResult = resultSet.size > 0;

  // Calcula acertos de cada bilhete
  const evaluated = batch.games.map((nums, idx) => {
    let hits = 0;
    if (hasResult) {
      for (const n of nums) {
        if (resultSet.has(n)) hits++;
      }
    }
    return { idx, nums, hits };
  });

  // Contagem por faixa oficial de premiação
  const tierCounts = {};
  for (const tier of batchGame.prizeTiers) tierCounts[tier] = 0;
  let totalWinning = 0;
  const minPrize = batchGame.prizeTiers[0];

  if (hasResult) {
    for (const item of evaluated) {
      if (tierCounts[item.hits] !== undefined) tierCounts[item.hits]++;
      if (item.hits >= minPrize) totalWinning++;
    }
  }

  // Cards de resumo de pontuação
  const summaryEl = document.getElementById('checker-summary-cards');
  summaryEl.className = `grid gap-2.5 ${
    batchGame.prizeTiers.length === 5 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-3'
  }`;

  summaryEl.innerHTML = batchGame.prizeTiers
    .map((tier) => {
      const count = tierCounts[tier] || 0;
      const hitGlow =
        count > 0
          ? 'border-emerald-500/60 bg-emerald-500/15 shadow-[0_0_20px_rgba(16,185,129,0.2)]'
          : 'border-slate-800 bg-slate-900/70';
      const label =
        batch.gameId === 'megasena'
          ? tier === 4
            ? 'Quadra'
            : tier === 5
            ? 'Quina'
            : 'Sena'
          : `${tier} Pontos`;
      return `
        <div class="p-3 rounded-xl border text-center ${hitGlow}">
          <p class="text-[11px] font-semibold text-slate-300">${label}</p>
          <p class="text-2xl font-extrabold mt-0.5 ${count > 0 ? 'text-emerald-400' : 'text-slate-400'}">${count}</p>
        </div>`;
    })
    .join('');

  // Filtros rápidos por faixa
  const tierFiltersEl = document.getElementById('checker-tier-filters');
  const activeTier = state.checkerTierFilter || 'all';
  const filterBtns = [
    { id: 'all', label: `Todos (${evaluated.length})` },
    ...(hasResult ? [{ id: 'winners', label: `Premiados (${totalWinning})` }] : []),
    ...(hasResult
      ? batchGame.prizeTiers.map((t) => ({
          id: String(t),
          label: `${t} acertos (${tierCounts[t]})`
        }))
      : [])
  ];

  tierFiltersEl.innerHTML = filterBtns
    .map(
      (btn) =>
        `<button type="button" data-tier-filter="${btn.id}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
          activeTier === btn.id
            ? 'accent-bg text-white'
            : 'bg-slate-900/80 text-slate-400 hover:text-white border border-slate-800'
        }">${btn.label}</button>`
    )
    .join('');

  tierFiltersEl.querySelectorAll('[data-tier-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onTierFilter(btn.getAttribute('data-tier-filter'));
    });
  });

  // Filtra bilhetes para exibição
  let filtered = evaluated;
  if (hasResult) {
    if (activeTier === 'winners') {
      filtered = evaluated.filter((e) => e.hits >= minPrize);
    } else if (activeTier !== 'all') {
      const target = parseInt(activeTier, 10);
      filtered = evaluated.filter((e) => e.hits === target);
    }
    // Ordena pelos maiores acertos primeiro
    filtered = [...filtered].sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  }

  const ticketsEl = document.getElementById('checker-tickets-list');
  if (filtered.length === 0) {
    ticketsEl.innerHTML =
      '<p class="text-xs text-slate-400 text-center py-6">Nenhum bilhete nesta faixa de pontuação.</p>';
    return;
  }

  const displaySlice = filtered.slice(0, 250);
  ticketsEl.innerHTML = displaySlice
    .map((item) => {
      const isWinner = hasResult && item.hits >= minPrize;
      const pills = item.nums
        .map((n) => {
          const cls = !hasResult ? 'accent' : resultSet.has(n) ? 'hit' : 'miss';
          return `<span class="num-pill ${cls}">${formatNumber(n)}</span>`;
        })
        .join('');

      const hitBadge = hasResult
        ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
            isWinner
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
              : 'bg-slate-800 text-slate-400'
          }">${item.hits} acerto${item.hits === 1 ? '' : 's'}</span>`
        : '';

      return `
        <div class="p-3 rounded-xl border ${
          isWinner
            ? 'bg-emerald-950/25 border-emerald-500/40'
            : 'bg-slate-900/75 border-slate-800/90'
        } space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-400">BILHETE #${String(item.idx + 1).padStart(3, '0')}</span>
            ${hitBadge}
          </div>
          <div class="flex flex-wrap gap-1.5">${pills}</div>
        </div>`;
    })
    .join('');

  if (filtered.length > 250) {
    ticketsEl.innerHTML += `<p class="text-[11px] text-center text-slate-400 py-2">Exibindo os 250 bilhetes de maior pontuação de ${filtered.length}. Exporte em TXT/CSV para ver todos.</p>`;
  }
}
