// 22 Dec 2026: every area write refreshes the module's data; stale-record errors do too.
import { useMutation, useQueryClient } from '@tanstack/react-query';

export function useAreaMutation(mutationFn, onDone) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['area'] });
  return useMutation({
    mutationFn,
    onSuccess: (data) => { onDone?.(data); return refresh(); },
    onError: (error) => { if ([403, 404, 409].includes(error.status)) refresh(); },
  });
}
