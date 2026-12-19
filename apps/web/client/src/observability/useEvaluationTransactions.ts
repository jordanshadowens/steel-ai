import { useEffect, useState } from 'react';
import { fetchEvaluationTransactions, type EvaluationTransaction } from './evaluationTransactionsApi';

/** Shared evaluation-transaction poll for reverse links and Observability search. */
export function useEvaluationTransactions(intervalMs = 10000) {
  const [transactions, setTransactions] = useState<EvaluationTransaction[]>([]);

  useEffect(() => {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await fetchEvaluationTransactions(request.signal);
        if (!request.signal.aborted) setTransactions(next);
      } catch {
        if (!request.signal.aborted) setTransactions(current => current);
      } finally {
        if (!request.signal.aborted) timer = setTimeout(load, intervalMs);
      }
    }
    void load();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [intervalMs]);

  return transactions;
}
