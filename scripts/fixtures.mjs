// Made-up Trading 212 responses with the same shape as the real API
export const order = () => ({
  order: {
    id: 1001, type: 'MARKET', ticker: 'VWRPl_EQ', status: 'FILLED', side: 'BUY', currency: 'GBP',
    createdAt: '2026-12-01T09:00:00.000Z',
    instrument: { ticker: 'VWRPl_EQ', name: 'Vanguard FTSE All-World', isin: 'IE00BK5BQT80', currency: 'GBP' },
  },
  fill: {
    id: 5001, quantity: 2, price: 140, type: 'TRADE', tradingMethod: 'TOTV',
    filledAt: '2026-12-01T09:00:05.000Z',
    walletImpact: { currency: 'GBP', netValue: -280, fxRate: 1, taxes: [] },
  },
})

export const sellOrder = () => {
  const o = order()
  o.order.id = 1002
  o.order.side = 'SELL'
  o.fill.id = 5002
  o.fill.quantity = -1
  o.fill.filledAt = '2026-12-02T10:00:00.000Z'
  o.fill.walletImpact = { currency: 'GBP', netValue: 150, realisedProfitLoss: 10, fxRate: 1, taxes: [] }
  return o
}

// Cancelled orders come back with no fill
export const cancelledOrder = () => {
  const o = order()
  o.order.id = 1003
  o.order.status = 'CANCELLED'
  delete o.fill
  return o
}

export const dividend = () => ({
  ticker: 'VWRPl_EQ', reference: 'div-1', quantity: 2, amount: 1.25, currency: 'GBP',
  grossAmountPerShare: 0.6, amountInEuro: 1.45, paidOn: '2026-12-03T14:00:00.000Z', type: 'ORDINARY',
  instrument: { ticker: 'VWRPl_EQ', name: 'Vanguard FTSE All-World', isin: 'IE00BK5BQT80', currency: 'GBP' },
})

export const deposit = () => ({
  type: 'DEPOSIT', amount: 500, currency: 'GBP', reference: 'dep-1', dateTime: '2026-11-30T08:00:00.000Z',
})

export const cash = () => ({ free: 10, total: 1234.56, ppl: 5, result: 0, invested: 1200, pieCash: 0, blocked: 0 })

export const position = (quantity = 1) => ({
  instrument: { ticker: 'VWRPl_EQ', name: 'Vanguard FTSE All-World', isin: 'IE00BK5BQT80', currency: 'GBP' },
  createdAt: '2026-01-01T00:00:00.000Z', quantity, currentPrice: 141, averagePricePaid: 135,
})

export const responses = () => ({
  orders: [order(), sellOrder(), cancelledOrder()],
  dividends: [dividend()],
  movements: [deposit()],
  account: cash(),
  live: [position()],
})
