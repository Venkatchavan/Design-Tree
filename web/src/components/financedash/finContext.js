import { createContext, useContext } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '../../lib/toast.js';

export const FinContext = createContext(null);
export const useFin = () => useContext(FinContext);

// Every write reloads the source data, so all figures are calculated again.
export function useFinMutation(fn, { done = 'Saved', onSuccess } = {}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, variables) => {
      await client.invalidateQueries({ queryKey: ['finance-dash'] });
      const text = typeof done === 'function' ? done(result, variables) : done;
      if (text) toast.success(text);
      onSuccess?.(result, variables);
    },
  });
}
