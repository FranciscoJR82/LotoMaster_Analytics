/**
 * LotoMaster Analytics — Configurações Oficiais das Loterias & Regras Matemáticas
 */

export const GAMES = {
  lotofacil: {
    id: 'lotofacil',
    name: 'Lotofácil',
    shortName: 'LF',
    themeColor: '#8b5cf6',
    themeLight: '#a78bfa',
    totalNumbers: 25,
    rows: 5,
    cols: 5,
    drawSize: 15,
    minBet: 15,
    maxBet: 20,
    basePrice: 3.0,
    prizeTiers: [11, 12, 13, 14, 15],
    prizeLabels: {
      11: '11 Pontos',
      12: '12 Pontos',
      13: '13 Pontos',
      14: '14 Pontos',
      15: '15 Pontos (Prêmio Máximo)'
    },
    apiSlugs: {
      caixa: 'lotofacil',
      heroku: 'lotofacil',
      guidi: 'lotofacil'
    },
    sets: {
      moldura: new Set([1, 2, 3, 4, 5, 6, 10, 11, 15, 16, 20, 21, 22, 23, 24, 25]),
      centro: new Set([7, 8, 9, 12, 13, 14, 17, 18, 19]),
      primos: new Set([2, 3, 5, 7, 11, 13, 17, 19, 23]),
      fibonacci: new Set([1, 2, 3, 5, 8, 13, 21])
    },
    guarantees: [
      { t: 14, m: 15, label: 'Garantir 14 pontos (acertando 15)' },
      { t: 13, m: 15, label: 'Garantir 13 pontos (acertando 15)' },
      { t: 12, m: 15, label: 'Garantir 12 pontos (acertando 15)' },
      { t: 11, m: 15, label: 'Garantir 11 pontos (acertando 15)' }
    ],
    defaultFilters: {
      even: { enabled: true, min: 6, max: 9 },
      repeats: { enabled: true, min: 8, max: 10 },
      moldura: { enabled: true, min: 9, max: 11 },
      sum: { enabled: true, min: 175, max: 215 },
      primes: { enabled: true, min: 4, max: 6 },
      fibonacci: { enabled: true, min: 3, max: 5 },
      rowCol: { enabled: true, minRow: 1, maxRow: 4, minCol: 1, maxCol: 4 }
    }
  },

  megasena: {
    id: 'megasena',
    name: 'Mega-Sena',
    shortName: 'MS',
    themeColor: '#10b981',
    themeLight: '#34d399',
    totalNumbers: 60,
    rows: 6,
    cols: 10,
    drawSize: 6,
    minBet: 6,
    maxBet: 15,
    basePrice: 5.0,
    prizeTiers: [4, 5, 6],
    prizeLabels: {
      4: 'Quadra (4 acertos)',
      5: 'Quina (5 acertos)',
      6: 'Sena (6 acertos)'
    },
    apiSlugs: {
      caixa: 'megasena',
      heroku: 'megasena',
      guidi: 'megasena'
    },
    sets: {
      moldura: new Set([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
        11, 20, 21, 30, 31, 40, 41, 50,
        51, 52, 53, 54, 55, 56, 57, 58, 59, 60
      ]),
      quadrantes: [
        new Set([1, 2, 3, 4, 5, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25]),
        new Set([6, 7, 8, 9, 10, 16, 17, 18, 19, 20, 26, 27, 28, 29, 30]),
        new Set([31, 32, 33, 34, 35, 41, 42, 43, 44, 45, 51, 52, 53, 54, 55]),
        new Set([36, 37, 38, 39, 40, 46, 47, 48, 49, 50, 56, 57, 58, 59, 60])
      ]
    },
    guarantees: [
      { t: 5, m: 6, label: 'Garantir Quina (acertando a Sena)' },
      { t: 4, m: 6, label: 'Garantir Quadra (acertando a Sena)' },
      { t: 4, m: 5, label: 'Garantir Quadra (acertando a Quina)' }
    ],
    defaultFilters: {
      even: { enabled: true, min: 2, max: 4 },
      sum: { enabled: true, min: 144, max: 226 },
      quadrants: { enabled: true, minOccupied: 3, maxOccupied: 4, maxPerQuadrant: 3 },
      repeats: { enabled: true, min: 0, max: 1 },
      consecutive: { enabled: true, maxPairs: 1, blockTriples: true },
      rowCol: { enabled: true, minRow: 0, maxRow: 2, minCol: 0, maxCol: 2 },
      moldura: { enabled: true, min: 2, max: 3 }
    }
  }
};

export function formatNumber(n) {
  return String(n).padStart(2, '0');
}

export function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(value);
}

export function cloneDefaultFilters(gameId) {
  return JSON.parse(JSON.stringify(GAMES[gameId].defaultFilters));
}
