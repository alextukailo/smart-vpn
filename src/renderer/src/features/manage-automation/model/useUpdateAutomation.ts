import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import {
  settingsApi,
  settingsKeys,
} from '@renderer/entities/settings';

export const useUpdateAutomation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [
      ...settingsKeys.all,
      'automation',
    ],

    scope: {
      id: 'settings-mutations',
    },

    mutationFn: settingsApi.updateAutomation,

    retry: false,

    onSuccess: (settings) => {
      queryClient.setQueryData(
        settingsKeys.detail(),
        settings,
      );
    },
  });
};
