import { steelApi } from './steelApi';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

type Allowance = { used: number; limit: number; warning: 80 | 95 | null };

export type WorkspaceUsage = {
  plan: 'free' | 'pro' | 'legacy';
  onboardingComplete: boolean;
  features: { observability: boolean };
  basicRequestActivity?: { requests: number; start: number; end: number };
  checkoutAvailable: boolean;
  checkoutPending?: true;
  portalAvailable: boolean;
  storage?: Allowance;
  sqlite?: Allowance;
  requests?: Allowance;
  downloads?: Allowance;
  cycleEnd?: number;
};

export type CheckoutConfirmationStatus = 'active' | 'pending' | 'unavailable';

const workspaceBillingApi = steelApi
  .enhanceEndpoints({ addTagTypes: ['WorkspaceBilling'] })
  .injectEndpoints({
    endpoints: build => ({
      workspaceUsage: build.query<WorkspaceUsage, void>({
        query: () => '/billing/usage',
        providesTags: ['WorkspaceBilling'],
      }),
      completeWorkspaceOnboarding: build.mutation<{ onboardingComplete: true }, void>({
        query: () => ({ url: '/billing/onboarding', method: 'POST' }),
        async onQueryStarted(_args, { dispatch, queryFulfilled }) {
          try {
            await queryFulfilled;
            dispatch(workspaceBillingApi.util.updateQueryData('workspaceUsage', undefined, usage => {
              usage.onboardingComplete = true;
            }));
          } catch {
            // Let the form present the server error, and leave onboarding available for retry.
          }
        },
      }),
      openWorkspaceBilling: build.mutation<{ url: string }, 'checkout' | 'portal'>({
        query: action => ({ url: '/billing/' + action, method: 'POST' }),
      }),
      confirmWorkspaceCheckout: build.mutation<{ status: CheckoutConfirmationStatus }, void>({
        query: () => ({ url: '/billing/checkout-confirmation', method: 'POST', timeout: 15_000 }),
        invalidatesTags: result => result && result.status !== 'pending' ? ['WorkspaceBilling'] : [],
      }),
    }),
  });

export const {
  useWorkspaceUsageQuery,
  useCompleteWorkspaceOnboardingMutation,
  useOpenWorkspaceBillingMutation,
  useConfirmWorkspaceCheckoutMutation,
} = workspaceBillingApi;

export function billingError(error: FetchBaseQueryError | object | undefined, fallback: string): string {
  if (error && 'data' in error && error.data && typeof error.data === 'object' &&
      'error' in error.data && typeof error.data.error === 'string') return error.data.error;
  return fallback;
}
