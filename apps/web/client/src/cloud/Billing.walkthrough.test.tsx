import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureRuntime, endAccount } from '../auth/session';
import { resetLocalWalkthroughState } from './localWalkthrough';
import { Billing } from './Billing';

beforeEach(() => {
  resetLocalWalkthroughState();
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  cleanup();
  resetLocalWalkthroughState();
  endAccount();
  vi.unstubAllGlobals();
});

it('does not prompt for sign-in or open Stripe during local walkthrough checkout', async () => {
  const assign = vi.fn();
  const fetchMock = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  vi.stubGlobal('fetch', fetchMock);

  render(<Billing />);
  expect(screen.getByText(/staging login-off walkthrough/i)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Start Developer checkout' }));
  await waitFor(() => expect(screen.getByText(/no Stripe charge/i)).toBeTruthy());
  expect(assign).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});
