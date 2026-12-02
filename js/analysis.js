/* 공통 거래일을 사용하는 비교 및 과거 시나리오 계산 */
((root) => {
  const dayMs = 86_400_000;
  const positive = (value) => Number.isFinite(value) && value > 0;

  function align(series, { days, through } = {}) {
    if (!series.length || series.some((rows) => !rows.length)) return [];
    const maps = series.map((rows) => new Map(rows.filter((r) => positive(r[1]))));
    const common = [...maps[0].keys()].filter((day) => (!through || day <= through)
      && maps.every((map) => map.has(day))).sort();
    if (!common.length) return [];
    const from = days ? new Date(Date.parse(common.at(-1)) - days * dayMs).toISOString().slice(0, 10) : '';
    return common.filter((day) => day >= from).map((day) => [day, ...maps.map((map) => map.get(day))]);
  }

  function normalize(rows) {
    return rows.map(([day, ...values]) => [day, ...values.map((value, i) => 100 * value / rows[0][i + 1])]);
  }

  function correlation(rows) {
    if (rows.length < 4) return [];
    const columns = rows[0].slice(1).map((_, i) => rows.slice(1)
      .map((row, j) => Math.log(row[i + 1] / rows[j][i + 1])));
    const centered = columns.map((col) => {
      const mean = col.reduce((a, b) => a + b, 0) / col.length;
      return col.map((n) => n - mean);
    });
    const norm = centered.map((col) => Math.hypot(...col));
    return centered.map((a, i) => centered.map((b, j) => {
      const divisor = norm[i] * norm[j];
      if (!divisor) return null;
      return Math.max(-1, Math.min(1, a.reduce((sum, n, k) => sum + n * b[k], 0) / divisor));
    }));
  }

  function portfolio(rows, weights) {
    if (!rows.length) return [];
    let holdings = weights.map((weight) => weight * 100);
    return rows.map((row, i) => {
      if (i) holdings = holdings.map((value, j) => value * row[j + 1] / rows[i - 1][j + 1]);
      const balance = holdings.reduce((sum, value) => sum + value, 0);
      if (i && row[0].slice(0, 4) !== rows[i - 1][0].slice(0, 4)) holdings = weights.map((weight) => balance * weight);
      return [row[0], balance];
    });
  }

  function drawdown(rows) {
    let peak = rows[0];
    let max = 0;
    let recovery = 0;
    let unrecovered = false;
    for (const row of rows) {
      if (row[1] >= peak[1]) {
        if (unrecovered) recovery = Math.max(recovery, Math.round((Date.parse(row[0]) - Date.parse(peak[0])) / dayMs));
        peak = row;
        unrecovered = false;
      } else {
        max = Math.min(max, row[1] / peak[1] - 1);
        unrecovered = true;
      }
    }
    return { max, recovery, unrecovered };
  }

  function yearlyCloses(rows) {
    const years = new Map();
    for (const row of rows) years.set(row[0].slice(0, 4), row);
    return [...years.values()];
  }

  function retirement(returns, initial, withdrawal, inflation, delay = 0) {
    let balance = initial;
    let failure = null;
    const rows = [{ year: 0, balance, withdrawal: 0 }];
    returns.forEach((rate, index) => {
      const year = index + 1;
      const wanted = index < delay ? 0 : withdrawal * (1 + inflation) ** (index - delay);
      const paid = Math.min(balance, wanted);
      if (paid < wanted && failure === null) failure = year;
      balance = (balance - paid) * (1 + rate);
      rows.push({ year, balance, withdrawal: paid });
    });
    return { rows, failure };
  }

  const api = { align, normalize, correlation, portfolio, drawdown, yearlyCloses, retirement };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AssetAnalysis = api;
})(globalThis);
