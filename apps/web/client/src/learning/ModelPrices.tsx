import { useState } from 'react';
import catalog from '../../../../../packages/connector/src/model-catalog.json';
import { routeHref } from '../app/router';
import './learning.css';

const money = (amount: number) => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4}).format(amount);
const quantity = (raw: string) => Math.max(0, Math.min(10000000, Math.floor(Number(raw) || 0)));

export function ModelPrices() {
  const [input, setInput] = useState(1000);
  const [output, setOutput] = useState(250);
  const [runs, setRuns] = useState(1000);
  const rows = catalog.models.map(model => ({...model, cost: (input * model.inputUsd + output * model.outputUsd) * runs / 1_000_000})).sort((a, b) => a.cost - b.cost);
  return <section className="learning-page">
    <div className="learning-heading">
      <p className="learning-kicker">Model leaderboard</p>
      <h1>Price a client workflow</h1>
      <p>Compare the same token workload across four model families. Use your own provider account or host your own open-weight model.</p>
    </div>
    <div className="learning-panel">
      <h2>Estimate monthly model spend</h2>
      <div className="price-inputs">
        <label>Input tokens per run<input type="number" min="0" max="10000000" step="1" value={input} onChange={e => setInput(quantity(e.target.value))} /></label>
        <label>Output tokens per run<input type="number" min="0" max="10000000" step="1" value={output} onChange={e => setOutput(quantity(e.target.value))} /></label>
        <label>Runs per month<input type="number" min="0" max="10000000" step="1" value={runs} onChange={e => setRuns(quantity(e.target.value))} /></label>
      </div>
      <div className="price-table-wrap"><table className="price-table model-price-table">
        <caption>Ranked by estimated monthly text token spend (USD)</caption>
        <thead><tr><th scope="col">Model / provider</th><th scope="col">Input / 1M</th><th scope="col">Output / 1M</th><th scope="col">Estimate</th><th scope="col">Rates</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.model}><th scope="row">{row.name}<small>{row.family} · {row.provider}</small></th><td><span className="price-mobile-label">Input / 1M</span>{money(row.inputUsd)}</td><td><span className="price-mobile-label">Output / 1M</span>{money(row.outputUsd)}</td><td><span className="price-mobile-label">Monthly estimate</span><strong>{money(row.cost)}</strong></td><td><a href={row.source} target="_blank" rel="noreferrer">Source ↗</a></td></tr>)}</tbody>
      </table></div>
      <p className="learning-note">Reference rates reviewed {catalog.asOf}. Standard uncached text token estimates exclude tools, storage, batch or cache discounts, and Steel workspace fees. Meta's listed cost is DeepInfra hosting. Actual charges are determined by your provider.</p>
      <a className="btn btn-primary" href={routeHref('settings', new URLSearchParams({section: 'ai'}))}>Connect a model</a>
    </div>
  </section>;
}
